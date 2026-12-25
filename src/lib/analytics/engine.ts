import type { NdrReasonCode, SupportedLanguage } from "@/lib/schemas/ndr";

export const DEFAULT_ESTIMATED_RTO_COST_INR = 175; // Midpoint of client brief ₹150–₹200
export const DEFAULT_ESTIMATED_VOICE_CALL_COST_INR = 2.5; // Illustrative per-call telecom estimate

export interface AnalyticsShipmentRecord {
  awb: string;
  ndr_id: string;
  brand_name: string;
  reason_code: NdrReasonCode;
  attempted_at: string;
  tms_status: string;
  ndr_status: string;
  opted_out: boolean;
  preferred_language: SupportedLanguage | null;
  address_city: string;
  address_pincode: string;
  customer_phone_masked: string;
}

export interface AnalyticsConversationRecord {
  id: string;
  awb: string;
  language: SupportedLanguage;
  state: string;
  control_mode: "ai" | "human";
  outcome: string | null;
  reminder_count: number;
  first_outbound_at: string | null;
  last_message_at: string | null;
  resolved_at: string | null;
  total_prompt_tokens: number;
  total_output_tokens: number;
  estimated_cost_inr: number;
}

export interface AnalyticsWritebackRecord {
  awb: string;
  action: string;
  status: string;
  idempotency_key: string;
}

export interface AnalyticsVoiceJobRecord {
  awb: string;
  status: string;
  customer_intent: string | null;
  answered_at: string | null;
}

export interface AnalyticsFilters {
  dateFrom?: string;
  dateTo?: string;
  brand?: string;
  reason?: string;
  language?: string;
  action?: string;
  handler?: "all" | "ai" | "human";
  estimatedRtoCostInr?: number;
  estimatedVoiceCallCostInr?: number;
}

export interface AnalyticsSummary {
  filters: Required<Pick<AnalyticsFilters, "estimatedRtoCostInr" | "estimatedVoiceCallCostInr">>;
  kpis: {
    totalNdrShipments: number;
    contactedCustomers: number;
    respondedCustomers: number;
    rescuedShipments: number; // Strictly verified TMS write-backs only!
    confirmedRtoShipments: number;
    unresolvedShipments: number;
    rescuePercent: number | null;
    firstContactResolutionPercent: number | null;
    avgResolutionMinutes: number | null;
    medianResolutionMinutes: number | null;
    reattemptSuccessRatePercent: number | null;
    customerResponseRatePercent: number | null;
    humanTakeoverRatePercent: number | null;
    reminderResponseRatePercent: number | null;
    voiceConversionRatePercent: number | null;
  };
  financials: {
    estimatedRtoCostAvoidedInr: number;
    estimatedAiCostInr: number;
    estimatedVoiceCostInr: number;
    totalOperatingCostInr: number;
    estimatedNetSavingsInr: number;
    costPerRescuedInr: number | null;
    isEstimate: true;
  };
  trends: Array<{
    date: string;
    ndrCount: number;
    rescuedCount: number;
    aiCostInr: number;
    rtoAvoidedInr: number;
  }>;
  outcomesDistribution: Array<{ label: string; count: number }>;
  byBrand: Array<{
    key: string;
    total: number;
    contacted: number;
    rescued: number;
    rto: number;
    rescuePercent: number | null;
    estimatedRtoAvoidedInr: number;
  }>;
  byLanguage: Array<{
    key: string;
    total: number;
    contacted: number;
    rescued: number;
    rescuePercent: number | null;
  }>;
  byReason: Array<{
    key: string;
    total: number;
    contacted: number;
    rescued: number;
    rto: number;
    rescuePercent: number | null;
  }>;
  exportRows: Array<{
    awb: string;
    ndrId: string;
    brand: string;
    reasonCode: string;
    language: string;
    tmsStatus: string;
    outcome: string;
    verifiedRescue: boolean;
    handler: string;
    city: string;
    pincode: string;
    phoneMasked: string;
    aiCostInr: number;
    attemptedDate: string;
  }>;
}

const RESCUE_ACTIONS = new Set(["reattempt", "address_update", "prepaid"]);

function pct(num: number, denom: number): number | null {
  if (denom <= 0) return null;
  return Math.round((num / denom) * 1000) / 10;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return Math.round(sorted[mid]!);
  return Math.round(((sorted[mid - 1]! + sorted[mid]!) / 2));
}

function dateKey(iso: string): string {
  return iso.slice(0, 10);
}

/**
 * Pure aggregation engine powering both /analytics dashboard and CSV exports.
 * Guarantees consistent denominators and strictly requires verified TMS
 * write-backs before counting a shipment as rescued.
 */
export function computeAdvancedAnalytics(params: {
  shipments: AnalyticsShipmentRecord[];
  conversations: AnalyticsConversationRecord[];
  writebacks: AnalyticsWritebackRecord[];
  voiceJobs?: AnalyticsVoiceJobRecord[];
  respondedConversationIds?: Set<string>;
  filters?: AnalyticsFilters;
}): AnalyticsSummary {
  const f = params.filters ?? {};
  const rtoCost =
    typeof f.estimatedRtoCostInr === "number" &&
    Number.isFinite(f.estimatedRtoCostInr) &&
    f.estimatedRtoCostInr >= 0
      ? f.estimatedRtoCostInr
      : DEFAULT_ESTIMATED_RTO_COST_INR;
  const voiceCostPerCall =
    typeof f.estimatedVoiceCallCostInr === "number" &&
    Number.isFinite(f.estimatedVoiceCallCostInr) &&
    f.estimatedVoiceCallCostInr >= 0
      ? f.estimatedVoiceCallCostInr
      : DEFAULT_ESTIMATED_VOICE_CALL_COST_INR;

  // Deduplicate shipments by AWB and writebacks by idempotency_key
  const uniqueShipmentsMap = new Map<string, AnalyticsShipmentRecord>();
  for (const s of params.shipments) {
    uniqueShipmentsMap.set(s.awb, s);
  }

  const verifiedRescueAwbs = new Set<string>();
  const verifiedReattemptAwbs = new Set<string>();
  const uniqueWbKeys = new Set<string>();
  for (const w of params.writebacks) {
    if (uniqueWbKeys.has(w.idempotency_key)) continue;
    uniqueWbKeys.add(w.idempotency_key);
    if (w.status === "verified" && RESCUE_ACTIONS.has(w.action)) {
      verifiedRescueAwbs.add(w.awb);
    }
    if (w.status === "verified" && w.action === "reattempt") {
      verifiedReattemptAwbs.add(w.awb);
    }
  }

  // Latest conversation per AWB
  const convByAwb = new Map<string, AnalyticsConversationRecord>();
  for (const c of params.conversations) {
    const prev = convByAwb.get(c.awb);
    if (!prev || (c.last_message_at ?? "") >= (prev.last_message_at ?? "")) {
      convByAwb.set(c.awb, c);
    }
  }

  // Apply filters
  const filteredShipments = Array.from(uniqueShipmentsMap.values()).filter((s) => {
    const d = dateKey(s.attempted_at);
    if (f.dateFrom && d < f.dateFrom) return false;
    if (f.dateTo && d > f.dateTo) return false;
    if (f.brand && s.brand_name !== f.brand) return false;
    if (f.reason && s.reason_code !== f.reason) return false;

    const conv = convByAwb.get(s.awb);
    const effLang = conv?.language ?? s.preferred_language ?? "en";
    if (f.language && effLang !== f.language) return false;
    if (f.action && (conv?.outcome ?? "unresolved") !== f.action) return false;
    if (f.handler === "human" && conv?.control_mode !== "human") return false;
    if (f.handler === "ai" && conv && conv.control_mode !== "ai") return false;
    if (f.handler === "ai" && !conv) return false;
    return true;
  });

  const allowedAwbs = new Set(filteredShipments.map((s) => s.awb));
  const filteredConvs = filteredShipments
    .map((s) => convByAwb.get(s.awb))
    .filter((c): c is AnalyticsConversationRecord => Boolean(c));

  const contactedCustomers = filteredConvs.filter(
    (c) => c.first_outbound_at !== null
  ).length;

  const respondedIds = params.respondedConversationIds;
  const respondedConvs = filteredConvs.filter((c) => {
    if (respondedIds) return respondedIds.has(c.id);
    return (
      c.last_message_at !== null &&
      c.first_outbound_at !== null &&
      c.last_message_at > c.first_outbound_at &&
      c.outcome !== "no_reply"
    );
  });

  // CRITICAL: Only count a shipment as rescued when a verified TMS write-back exists!
  const rescuedShipments = filteredShipments.filter((s) =>
    verifiedRescueAwbs.has(s.awb)
  ).length;

  const confirmedRtoShipments = filteredShipments.filter(
    (s) => s.tms_status === "RTO_CONFIRMED"
  ).length;

  const unresolvedShipments = Math.max(
    0,
    filteredShipments.length - rescuedShipments - confirmedRtoShipments
  );

  const firstContactResolved = filteredShipments.filter((s) => {
    const conv = convByAwb.get(s.awb);
    return (
      verifiedRescueAwbs.has(s.awb) &&
      conv !== undefined &&
      conv.reminder_count === 0
    );
  }).length;

  const humanTakeovers = filteredConvs.filter(
    (c) => c.control_mode === "human"
  ).length;

  const remindedConvs = filteredConvs.filter((c) => c.reminder_count >= 1);
  const reminderResponded = remindedConvs.filter(
    (c) =>
      c.outcome !== "no_reply" &&
      c.outcome !== null &&
      c.state === "RESOLVED"
  ).length;

  const reattemptDelivered = filteredShipments.filter(
    (s) => verifiedReattemptAwbs.has(s.awb) && s.tms_status === "DELIVERED"
  ).length;
  const reattemptTotal = filteredShipments.filter((s) =>
    verifiedReattemptAwbs.has(s.awb)
  ).length;

  const durations = filteredConvs
    .map((c) => {
      if (!c.first_outbound_at || !c.resolved_at) return null;
      const ms =
        new Date(c.resolved_at).getTime() -
        new Date(c.first_outbound_at).getTime();
      return ms >= 0 ? ms / 60_000 : null;
    })
    .filter((v): v is number => v !== null);

  const avgResolutionMinutes =
    durations.length > 0
      ? Math.round(durations.reduce((s, v) => s + v, 0) / durations.length)
      : null;

  const voiceJobs = (params.voiceJobs ?? []).filter((v) =>
    allowedAwbs.has(v.awb)
  );
  const voiceInitiated = voiceJobs.filter((v) => v.status !== "queued").length;
  const voiceConverted = voiceJobs.filter((v) =>
    ["reattempt_interest", "prepaid_interest"].includes(v.customer_intent ?? "")
  ).length;

  const estimatedAiCostInr = Number(
    filteredConvs
      .reduce((sum, c) => sum + Number(c.estimated_cost_inr ?? 0), 0)
      .toFixed(4)
  );
  const estimatedVoiceCostInr = Number(
    (voiceInitiated * voiceCostPerCall).toFixed(2)
  );
  const estimatedRtoCostAvoidedInr = Number(
    (rescuedShipments * rtoCost).toFixed(2)
  );
  const totalOperatingCostInr = Number(
    (estimatedAiCostInr + estimatedVoiceCostInr).toFixed(4)
  );
  const estimatedNetSavingsInr = Number(
    (estimatedRtoCostAvoidedInr - totalOperatingCostInr).toFixed(2)
  );

  // Daily trends
  const trendMap = new Map<
    string,
    { ndrCount: number; rescuedCount: number; aiCostInr: number }
  >();
  for (const s of filteredShipments) {
    const dk = dateKey(s.attempted_at);
    const curr = trendMap.get(dk) ?? { ndrCount: 0, rescuedCount: 0, aiCostInr: 0 };
    curr.ndrCount += 1;
    if (verifiedRescueAwbs.has(s.awb)) curr.rescuedCount += 1;
    const conv = convByAwb.get(s.awb);
    curr.aiCostInr += Number(conv?.estimated_cost_inr ?? 0);
    trendMap.set(dk, curr);
  }
  const trends = Array.from(trendMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, v]) => ({
      date,
      ndrCount: v.ndrCount,
      rescuedCount: v.rescuedCount,
      aiCostInr: Number(v.aiCostInr.toFixed(4)),
      rtoAvoidedInr: Number((v.rescuedCount * rtoCost).toFixed(2)),
    }));

  // Distributions & grouped tables
  const outcomeMap = new Map<string, number>();
  const brandMap = new Map<string, { total: number; contacted: number; rescued: number; rto: number }>();
  const langMap = new Map<string, { total: number; contacted: number; rescued: number }>();
  const reasonMap = new Map<string, { total: number; contacted: number; rescued: number; rto: number }>();

  const exportRows: AnalyticsSummary["exportRows"] = [];

  for (const s of filteredShipments) {
    const conv = convByAwb.get(s.awb);
    const isContacted = Boolean(conv?.first_outbound_at);
    const isRescued = verifiedRescueAwbs.has(s.awb);
    const isRto = s.tms_status === "RTO_CONFIRMED";
    const effLang = conv?.language ?? s.preferred_language ?? "en";
    const outcomeLabel = isRescued
      ? (conv?.outcome ?? "rescued")
      : isRto
        ? "rto"
        : s.opted_out
          ? "opt_out"
          : (conv?.outcome ?? "unresolved");

    outcomeMap.set(outcomeLabel, (outcomeMap.get(outcomeLabel) ?? 0) + 1);

    const bm = brandMap.get(s.brand_name) ?? { total: 0, contacted: 0, rescued: 0, rto: 0 };
    bm.total += 1;
    if (isContacted) bm.contacted += 1;
    if (isRescued) bm.rescued += 1;
    if (isRto) bm.rto += 1;
    brandMap.set(s.brand_name, bm);

    const lm = langMap.get(effLang) ?? { total: 0, contacted: 0, rescued: 0 };
    lm.total += 1;
    if (isContacted) lm.contacted += 1;
    if (isRescued) lm.rescued += 1;
    langMap.set(effLang, lm);

    const rm = reasonMap.get(s.reason_code) ?? { total: 0, contacted: 0, rescued: 0, rto: 0 };
    rm.total += 1;
    if (isContacted) rm.contacted += 1;
    if (isRescued) rm.rescued += 1;
    if (isRto) rm.rto += 1;
    reasonMap.set(s.reason_code, rm);

    exportRows.push({
      awb: s.awb,
      ndrId: s.ndr_id,
      brand: s.brand_name,
      reasonCode: s.reason_code,
      language: effLang,
      tmsStatus: s.tms_status,
      outcome: outcomeLabel,
      verifiedRescue: isRescued,
      handler: conv?.control_mode ?? "none",
      city: s.address_city,
      pincode: s.address_pincode,
      phoneMasked: s.customer_phone_masked,
      aiCostInr: Number(conv?.estimated_cost_inr ?? 0),
      attemptedDate: dateKey(s.attempted_at),
    });
  }

  return {
    filters: {
      estimatedRtoCostInr: rtoCost,
      estimatedVoiceCallCostInr: voiceCostPerCall,
    },
    kpis: {
      totalNdrShipments: filteredShipments.length,
      contactedCustomers,
      respondedCustomers: respondedConvs.length,
      rescuedShipments,
      confirmedRtoShipments,
      unresolvedShipments,
      rescuePercent: pct(rescuedShipments, contactedCustomers),
      firstContactResolutionPercent: pct(firstContactResolved, contactedCustomers),
      avgResolutionMinutes,
      medianResolutionMinutes: median(durations),
      reattemptSuccessRatePercent: pct(reattemptDelivered, reattemptTotal),
      customerResponseRatePercent: pct(respondedConvs.length, contactedCustomers),
      humanTakeoverRatePercent: pct(humanTakeovers, filteredConvs.length),
      reminderResponseRatePercent: pct(reminderResponded, remindedConvs.length),
      voiceConversionRatePercent: pct(voiceConverted, voiceInitiated),
    },
    financials: {
      estimatedRtoCostAvoidedInr,
      estimatedAiCostInr,
      estimatedVoiceCostInr,
      totalOperatingCostInr,
      estimatedNetSavingsInr,
      costPerRescuedInr:
        rescuedShipments > 0
          ? Number((totalOperatingCostInr / rescuedShipments).toFixed(4))
          : null,
      isEstimate: true,
    },
    trends,
    outcomesDistribution: Array.from(outcomeMap.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count),
    byBrand: Array.from(brandMap.entries())
      .map(([key, v]) => ({
        key,
        ...v,
        rescuePercent: pct(v.rescued, v.contacted),
        estimatedRtoAvoidedInr: Number((v.rescued * rtoCost).toFixed(2)),
      }))
      .sort((a, b) => b.total - a.total),
    byLanguage: Array.from(langMap.entries())
      .map(([key, v]) => ({
        key,
        ...v,
        rescuePercent: pct(v.rescued, v.contacted),
      }))
      .sort((a, b) => b.total - a.total),
    byReason: Array.from(reasonMap.entries())
      .map(([key, v]) => ({
        key,
        ...v,
        rescuePercent: pct(v.rescued, v.contacted),
      }))
      .sort((a, b) => b.total - a.total),
    exportRows,
  };
}

function csvCell(value: string | number | boolean | null): string {
  const s = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  if (safe.includes(",") || safe.includes('"') || safe.includes("\n")) {
    return `"${safe.replaceAll('"', '""')}"`;
  }
  return safe;
}

export function generateAnalyticsCsv(
  summary: AnalyticsSummary,
  type: "outcomes" | "recovery" | "brands" | "costs"
): string {
  if (type === "outcomes") {
    const header = [
      "awb",
      "ndr_id",
      "brand",
      "reason_code",
      "language",
      "tms_status",
      "outcome",
      "verified_rescue",
      "handler",
      "city",
      "pincode",
      "phone_masked",
      "ai_cost_inr",
      "attempted_date",
    ].join(",");
    const lines = summary.exportRows.map((r) =>
      [
        r.awb,
        r.ndrId,
        r.brand,
        r.reasonCode,
        r.language,
        r.tmsStatus,
        r.outcome,
        r.verifiedRescue,
        r.handler,
        r.city,
        r.pincode,
        r.phoneMasked,
        r.aiCostInr,
        r.attemptedDate,
      ]
        .map(csvCell)
        .join(",")
    );
    return [header, ...lines].join("\n");
  }

  if (type === "brands") {
    const header = "brand,total_ndrs,contacted,rescued_verified,rto,rescue_pct,estimated_rto_avoided_inr";
    const lines = summary.byBrand.map((b) =>
      [b.key, b.total, b.contacted, b.rescued, b.rto, b.rescuePercent ?? "", b.estimatedRtoAvoidedInr]
        .map(csvCell)
        .join(",")
    );
    return [header, ...lines].join("\n");
  }

  if (type === "costs") {
    const f = summary.financials;
    const rows = [
      ["metric", "value", "note"],
      ["estimated_rto_cost_per_shipment_inr", summary.filters.estimatedRtoCostInr, "Configured estimate (brief range INR 150-200)"],
      ["confirmed_rescued_shipments", summary.kpis.rescuedShipments, "Verified TMS write-backs only"],
      ["estimated_rto_cost_avoided_inr", f.estimatedRtoCostAvoidedInr, "Estimate, not audited actuals"],
      ["estimated_ai_cost_inr", f.estimatedAiCostInr, "From recorded Gemini token usage"],
      ["estimated_voice_cost_inr", f.estimatedVoiceCostInr, "Estimate based on configured per-call cost"],
      ["total_estimated_operating_cost_inr", f.totalOperatingCostInr, "AI + Voice"],
      ["estimated_net_savings_inr", f.estimatedNetSavingsInr, "Avoided RTO minus operating cost"],
      ["estimated_cost_per_rescued_inr", f.costPerRescuedInr ?? "", "Operating cost / verified rescues"],
    ];
    return rows.map((r) => r.map(csvCell).join(",")).join("\n");
  }

  const k = summary.kpis;
  const rows = [
    ["metric", "value", "denominator_note"],
    ["total_ndr_shipments", k.totalNdrShipments, "Filtered unique AWBs"],
    ["contacted_customers", k.contactedCustomers, "Conversations with first_outbound_at"],
    ["responded_customers", k.respondedCustomers, "Contacted with inbound reply"],
    ["rescued_shipments_verified", k.rescuedShipments, "Verified TMS write-back (reattempt/address/prepaid)"],
    ["confirmed_rto_shipments", k.confirmedRtoShipments, "tms_status = RTO_CONFIRMED"],
    ["unresolved_shipments", k.unresolvedShipments, "Total - Rescued - RTO"],
    ["rescue_percent", k.rescuePercent ?? "", "Rescued / Contacted"],
    ["first_contact_resolution_percent", k.firstContactResolutionPercent ?? "", "Rescued with 0 reminders / Contacted"],
    ["avg_resolution_minutes", k.avgResolutionMinutes ?? "", "Mean(resolved_at - first_outbound_at)"],
    ["median_resolution_minutes", k.medianResolutionMinutes ?? "", "Median(resolved_at - first_outbound_at)"],
    ["customer_response_rate_percent", k.customerResponseRatePercent ?? "", "Responded / Contacted"],
    ["human_takeover_rate_percent", k.humanTakeoverRatePercent ?? "", "Human-controlled / Total conversations"],
    ["reminder_response_rate_percent", k.reminderResponseRatePercent ?? "", "Resolved after reminder / Reminded"],
    ["voice_conversion_rate_percent", k.voiceConversionRatePercent ?? "", "Reattempt+Prepaid voice intent / Initiated calls"],
  ];
  return rows.map((r) => r.map(csvCell).join(",")).join("\n");
}
