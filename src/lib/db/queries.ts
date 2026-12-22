import "server-only";
import { createSupabaseAdminClient } from "./admin";
import type {
  BrandConfigRow,
  ConversationRow,
  DashboardMetrics,
  QueryResult,
  ShipmentRow,
} from "@/lib/types/database";
import type { NdrReasonCode } from "@/lib/schemas/ndr";

const EMPTY_METRICS: DashboardMetrics = {
  totalShipments: 0,
  openNdrs: 0,
  contactedConversations: 0,
  resolvedConversations: 0,
  rescuedShipments: 0,
  rescueRatePercent: null,
  pendingHumanInterventions: 0,
  rtoCount: 0,
  optedOutCount: 0,
  avgTimeToResolveMinutes: null,
  reasonDistribution: [],
  brandCounts: [],
};

const SHIPMENT_SAFE_COLUMNS = [
  "id",
  "ndr_id",
  "awb",
  "source",
  "tms_tenant_hash",
  "brand_id",
  "brand_name",
  "reason_code",
  "courier_remark",
  "attempt_no",
  "attempted_at",
  "payment_mode",
  "cod_amount",
  "customer_name",
  "customer_phone_masked",
  "preferred_language",
  "address_line1",
  "address_landmark",
  "address_city",
  "address_pincode",
  "items",
  "tms_status",
  "ndr_status",
  "next_attempt_date",
  "next_attempt_slot",
  "payment_link",
  "opted_out",
  "synced_at",
  "created_at",
  "updated_at",
].join(",");

/**
 * Compute all dashboard KPIs strictly from persisted PostgreSQL rows.
 * Returns configured=false with empty data when Supabase credentials are absent.
 */
export async function getDashboardMetrics(): Promise<
  QueryResult<DashboardMetrics>
> {
  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    return { configured: false, data: EMPTY_METRICS, error: null };
  }

  try {
    const [
      totalShipRes,
      openNdrRes,
      optedOutRes,
      conversationsRes,
      shipmentBreakdownsRes,
    ] = await Promise.all([
      supabase.from("shipments").select("id", { count: "exact", head: true }),
      supabase
        .from("shipments")
        .select("id", { count: "exact", head: true })
        .eq("ndr_status", "open"),
      supabase
        .from("shipments")
        .select("id", { count: "exact", head: true })
        .eq("opted_out", true),
      supabase
        .from("conversations")
        .select(
          "id,state,outcome,needs_human,first_outbound_at,resolved_at,control_mode"
        ),
      supabase.from("shipments").select("reason_code,brand_name"),
    ]);

    const firstError =
      totalShipRes.error ||
      openNdrRes.error ||
      optedOutRes.error ||
      conversationsRes.error ||
      shipmentBreakdownsRes.error;

    if (firstError) {
      return { configured: true, data: EMPTY_METRICS, error: firstError.message };
    }

    const conversations = (conversationsRes.data ?? []) as Array<{
      id: string;
      state: string;
      outcome: string | null;
      needs_human: boolean;
      first_outbound_at: string | null;
      resolved_at: string | null;
      control_mode: string;
    }>;

    const contactedConversations = conversations.filter(
      (c) => c.first_outbound_at !== null
    ).length;

    const resolved = conversations.filter((c) => c.resolved_at !== null);
    const rescuedShipments = conversations.filter((c) =>
      ["reattempt", "address_update", "prepaid"].includes(c.outcome ?? "")
    ).length;

    const pendingHumanInterventions = conversations.filter(
      (c) => c.needs_human || c.control_mode === "human" || c.state === "ESCALATED_OPS"
    ).length;

    const resolveDurations = resolved
      .map((c) => {
        if (!c.first_outbound_at || !c.resolved_at) return null;
        const diffMs =
          new Date(c.resolved_at).getTime() -
          new Date(c.first_outbound_at).getTime();
        return diffMs >= 0 ? diffMs / 60000 : null;
      })
      .filter((v): v is number => v !== null);

    const avgTimeToResolveMinutes =
      resolveDurations.length > 0
        ? Math.round(
            resolveDurations.reduce((sum, v) => sum + v, 0) /
              resolveDurations.length
          )
        : null;

    const rescueRatePercent =
      contactedConversations > 0
        ? Math.round((rescuedShipments / contactedConversations) * 1000) / 10
        : null;

    const reasonMap = new Map<NdrReasonCode, number>();
    const brandMap = new Map<string, number>();

    for (const row of (shipmentBreakdownsRes.data ?? []) as Array<{
      reason_code: NdrReasonCode;
      brand_name: string;
    }>) {
      reasonMap.set(row.reason_code, (reasonMap.get(row.reason_code) ?? 0) + 1);
      brandMap.set(row.brand_name, (brandMap.get(row.brand_name) ?? 0) + 1);
    }

    const reasonDistribution = Array.from(reasonMap.entries())
      .map(([reasonCode, count]) => ({ reasonCode, count }))
      .sort((a, b) => b.count - a.count);

    const brandCounts = Array.from(brandMap.entries())
      .map(([brandName, count]) => ({ brandName, count }))
      .sort((a, b) => b.count - a.count);

    return {
      configured: true,
      error: null,
      data: {
        totalShipments: totalShipRes.count ?? 0,
        openNdrs: openNdrRes.count ?? 0,
        contactedConversations,
        resolvedConversations: resolved.length,
        rescuedShipments,
        rescueRatePercent,
        pendingHumanInterventions,
        rtoCount: 0,
        optedOutCount: optedOutRes.count ?? 0,
        avgTimeToResolveMinutes,
        reasonDistribution,
        brandCounts,
      },
    };
  } catch (err) {
    return {
      configured: true,
      data: EMPTY_METRICS,
      error: err instanceof Error ? err.message : "Failed to load metrics",
    };
  }
}

export interface ShipmentListParams {
  page?: number;
  pageSize?: number;
  reason?: string;
  brand?: string;
  status?: string;
  search?: string;
}

export async function listShipments(
  params: ShipmentListParams = {}
): Promise<QueryResult<{ rows: ShipmentRow[]; total: number; page: number; pageSize: number }>> {
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 25));

  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    return {
      configured: false,
      data: { rows: [], total: 0, page, pageSize },
      error: null,
    };
  }

  try {
    let query = supabase
      .from("shipments")
      .select(SHIPMENT_SAFE_COLUMNS, { count: "exact" })
      .order("attempted_at", { ascending: false })
      .range((page - 1) * pageSize, page * pageSize - 1);

    if (params.reason) query = query.eq("reason_code", params.reason);
    if (params.brand) query = query.eq("brand_name", params.brand);
    if (params.status) query = query.eq("tms_status", params.status);
    if (params.search?.trim()) {
      const term = params.search.trim().replaceAll(",", "");
      query = query.or(
        `awb.ilike.%${term}%,ndr_id.ilike.%${term}%,address_city.ilike.%${term}%,brand_name.ilike.%${term}%`
      );
    }

    const { data, error, count } = await query;
    if (error) {
      return {
        configured: true,
        data: { rows: [], total: 0, page, pageSize },
        error: error.message,
      };
    }

    return {
      configured: true,
      error: null,
      data: {
        rows: (data ?? []) as unknown as ShipmentRow[],
        total: count ?? 0,
        page,
        pageSize,
      },
    };
  } catch (err) {
    return {
      configured: true,
      data: { rows: [], total: 0, page, pageSize },
      error: err instanceof Error ? err.message : "Failed to load shipments",
    };
  }
}

export async function listConversations(limit = 50): Promise<
  QueryResult<ConversationRow[]>
> {
  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    return { configured: false, data: [], error: null };
  }

  try {
    const { data, error } = await supabase
      .from("conversations")
      .select("*")
      .order("updated_at", { ascending: false })
      .limit(Math.min(200, Math.max(1, limit)));

    if (error) {
      return { configured: true, data: [], error: error.message };
    }

    return {
      configured: true,
      error: null,
      data: (data ?? []) as unknown as ConversationRow[],
    };
  } catch (err) {
    return {
      configured: true,
      data: [],
      error:
        err instanceof Error ? err.message : "Failed to load conversations",
    };
  }
}

export async function listBrandConfigs(): Promise<QueryResult<BrandConfigRow[]>> {
  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    return { configured: false, data: [], error: null };
  }

  try {
    const { data, error } = await supabase
      .from("brand_configs")
      .select("*")
      .order("brand_name", { ascending: true });

    if (error) {
      return { configured: true, data: [], error: error.message };
    }

    return {
      configured: true,
      error: null,
      data: (data ?? []) as unknown as BrandConfigRow[],
    };
  } catch (err) {
    return {
      configured: true,
      data: [],
      error:
        err instanceof Error ? err.message : "Failed to load brand configs",
    };
  }
}
