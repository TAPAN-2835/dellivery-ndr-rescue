import type { NdrReasonCode } from "@/lib/schemas/ndr";
import type { DashboardMetrics } from "@/lib/types/database";

export interface MetricsInputConversation {
  state: string;
  outcome: string | null;
  needs_human: boolean;
  control_mode: string;
  first_outbound_at: string | null;
  resolved_at: string | null;
}

export interface MetricsInputShipment {
  reason_code: NdrReasonCode;
  brand_name: string;
  tms_status: string;
  ndr_status: string;
  opted_out: boolean;
}

/**
 * Pure KPI aggregation over real database records.
 * Shared between server queries and automated tests.
 */
export function computeDashboardMetrics(
  shipments: MetricsInputShipment[],
  conversations: MetricsInputConversation[]
): DashboardMetrics {
  const totalShipments = shipments.length;
  const openNdrs = shipments.filter((s) => s.ndr_status === "open").length;
  const optedOutCount = shipments.filter((s) => s.opted_out).length;
  const rtoCount = shipments.filter(
    (s) => s.tms_status === "RTO_CONFIRMED"
  ).length;

  const contactedConversations = conversations.filter(
    (c) => c.first_outbound_at !== null
  ).length;

  const resolved = conversations.filter((c) => c.resolved_at !== null);
  const rescuedShipments = conversations.filter((c) =>
    ["reattempt", "address_update", "prepaid"].includes(c.outcome ?? "")
  ).length;

  const pendingHumanInterventions = conversations.filter(
    (c) =>
      c.needs_human ||
      c.control_mode === "human" ||
      c.state === "ESCALATED_OPS"
  ).length;

  const durations = resolved
    .map((c) => {
      if (!c.first_outbound_at || !c.resolved_at) return null;
      const diffMs =
        new Date(c.resolved_at).getTime() -
        new Date(c.first_outbound_at).getTime();
      return diffMs >= 0 ? diffMs / 60000 : null;
    })
    .filter((v): v is number => v !== null);

  const avgTimeToResolveMinutes =
    durations.length > 0
      ? Math.round(durations.reduce((s, v) => s + v, 0) / durations.length)
      : null;

  const rescueRatePercent =
    contactedConversations > 0
      ? Math.round((rescuedShipments / contactedConversations) * 1000) / 10
      : null;

  const reasonMap = new Map<NdrReasonCode, number>();
  const brandMap = new Map<string, number>();

  for (const s of shipments) {
    reasonMap.set(s.reason_code, (reasonMap.get(s.reason_code) ?? 0) + 1);
    brandMap.set(s.brand_name, (brandMap.get(s.brand_name) ?? 0) + 1);
  }

  return {
    totalShipments,
    openNdrs,
    contactedConversations,
    resolvedConversations: resolved.length,
    rescuedShipments,
    rescueRatePercent,
    pendingHumanInterventions,
    rtoCount,
    optedOutCount,
    avgTimeToResolveMinutes,
    reasonDistribution: Array.from(reasonMap.entries())
      .map(([reasonCode, count]) => ({ reasonCode, count }))
      .sort((a, b) => b.count - a.count),
    brandCounts: Array.from(brandMap.entries())
      .map(([brandName, count]) => ({ brandName, count }))
      .sort((a, b) => b.count - a.count),
  };
}
