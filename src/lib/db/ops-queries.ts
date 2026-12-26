import "server-only";
import { createSupabaseAdminClient } from "./admin";
import { fetchAllRows } from "./pagination";
import { computeDashboardMetrics } from "./metrics";
import type {
  ConversationRow,
  DashboardMetrics,
  MessageRow,
  OpsConversationDetail,
  OpsInboxItem,
  OpsShipmentListRow,
  OpsWritebackSummary,
  QueryResult,
  ShipmentEventRow,
  ShipmentRow,
} from "@/lib/types/database";
import type { NdrReasonCode, SupportedLanguage } from "@/lib/schemas/ndr";

const EMPTY_METRICS: DashboardMetrics = computeDashboardMetrics([], []);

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

export async function getOpsDashboardMetrics(): Promise<
  QueryResult<DashboardMetrics>
> {
  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    return { configured: false, data: EMPTY_METRICS, error: null };
  }

  try {
    const [shipRes, convRes] = await Promise.all([
      fetchAllRows<{
        reason_code: NdrReasonCode;
        brand_name: string;
        tms_status: string;
        ndr_status: string;
        opted_out: boolean;
      }>(
        supabase,
        "shipments",
        "reason_code,brand_name,tms_status,ndr_status,opted_out"
      ),
      fetchAllRows<{
        state: string;
        outcome: string | null;
        needs_human: boolean;
        control_mode: string;
        first_outbound_at: string | null;
        resolved_at: string | null;
      }>(
        supabase,
        "conversations",
        "state,outcome,needs_human,control_mode,first_outbound_at,resolved_at"
      ),
    ]);

    const err = shipRes.error || convRes.error;
    if (err) {
      return { configured: true, data: EMPTY_METRICS, error: err };
    }

    return {
      configured: true,
      error: null,
      data: computeDashboardMetrics(shipRes.data, convRes.data),
    };
  } catch (err) {
    return {
      configured: true,
      data: EMPTY_METRICS,
      error: err instanceof Error ? err.message : "Failed to load metrics",
    };
  }
}

export interface OpsShipmentFilters {
  page?: number;
  pageSize?: number;
  search?: string;
  reason?: string;
  status?: string;
  brand?: string;
  contactStatus?: string;
  dateFrom?: string;
  dateTo?: string;
  humanOnly?: boolean;
}

export async function listOpsShipments(
  filters: OpsShipmentFilters = {}
): Promise<
  QueryResult<{
    rows: OpsShipmentListRow[];
    brands: string[];
    total: number;
    page: number;
    pageSize: number;
  }>
> {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 25));
  const supabase = createSupabaseAdminClient();

  if (!supabase) {
    return {
      configured: false,
      data: { rows: [], brands: [], total: 0, page, pageSize },
      error: null,
    };
  }

  try {
    const { data: brandRows } = await supabase
      .from("brand_configs")
      .select("brand_name")
      .order("brand_name", { ascending: true });
    const brands = (brandRows ?? []).map((b) => b.brand_name as string);

    // Pre-fetch conversation map for contact status / human intervention filters
    const { data: convRows } = await supabase
      .from("conversations")
      .select("id,awb,outcome,control_mode,needs_human,first_outbound_at,updated_at")
      .order("updated_at", { ascending: false });

    const latestConvByAwb = new Map<
      string,
      {
        id: string;
        outcome: ConversationRow["outcome"];
        controlMode: ConversationRow["control_mode"];
        needsHuman: boolean;
        contacted: boolean;
      }
    >();

    for (const c of (convRows ?? []) as Array<{
      id: string;
      awb: string;
      outcome: ConversationRow["outcome"];
      control_mode: ConversationRow["control_mode"];
      needs_human: boolean;
      first_outbound_at: string | null;
    }>) {
      if (!latestConvByAwb.has(c.awb)) {
        latestConvByAwb.set(c.awb, {
          id: c.id,
          outcome: c.outcome,
          controlMode: c.control_mode,
          needsHuman: Boolean(c.needs_human) || c.control_mode === "human",
          contacted: c.first_outbound_at !== null,
        });
      }
    }

    let query = supabase
      .from("shipments")
      .select(SHIPMENT_SAFE_COLUMNS, { count: "exact" })
      .order("attempted_at", { ascending: false });

    if (filters.reason) query = query.eq("reason_code", filters.reason);
    if (filters.status) query = query.eq("tms_status", filters.status);
    if (filters.brand) query = query.eq("brand_name", filters.brand);
    if (filters.dateFrom) query = query.gte("attempted_at", `${filters.dateFrom}T00:00:00.000Z`);
    if (filters.dateTo) query = query.lte("attempted_at", `${filters.dateTo}T23:59:59.999Z`);
    if (filters.search?.trim()) {
      const term = filters.search.trim().replaceAll(",", "");
      query = query.or(
        `awb.ilike.%${term}%,ndr_id.ilike.%${term}%,address_city.ilike.%${term}%,brand_name.ilike.%${term}%`
      );
    }

    // Apply conversation-derived filters cleanly
    const contactedAwbs = Array.from(latestConvByAwb.entries())
      .filter(([, v]) => v.contacted)
      .map(([awb]) => awb);
    const humanAwbs = Array.from(latestConvByAwb.entries())
      .filter(([, v]) => v.needsHuman)
      .map(([awb]) => awb);

    if (filters.humanOnly) {
      if (humanAwbs.length === 0) {
        return {
          configured: true,
          error: null,
          data: { rows: [], brands, total: 0, page, pageSize },
        };
      }
      query = query.in("awb", humanAwbs);
    }

    if (filters.contactStatus === "contacted") {
      if (contactedAwbs.length === 0) {
        return {
          configured: true,
          error: null,
          data: { rows: [], brands, total: 0, page, pageSize },
        };
      }
      query = query.in("awb", contactedAwbs);
    } else if (filters.contactStatus === "uncontacted" && contactedAwbs.length > 0) {
      query = query.not("awb", "in", `(${contactedAwbs.map((a) => `"${a}"`).join(",")})`);
    }

    query = query.range((page - 1) * pageSize, page * pageSize - 1);

    const { data, error, count } = await query;
    if (error) {
      return {
        configured: true,
        data: { rows: [], brands, total: 0, page, pageSize },
        error: error.message,
      };
    }

    const rows: OpsShipmentListRow[] = ((data ?? []) as unknown as ShipmentRow[]).map(
      (s) => {
        const conv = latestConvByAwb.get(s.awb);
        return {
          ...s,
          latestConversationId: conv?.id ?? null,
          contactStatus: conv?.contacted ? "contacted" : "uncontacted",
          agentOutcome: conv?.outcome ?? null,
          controlMode: conv?.controlMode ?? null,
          needsHuman: conv?.needsHuman ?? false,
        };
      }
    );

    return {
      configured: true,
      error: null,
      data: { rows, brands, total: count ?? 0, page, pageSize },
    };
  } catch (err) {
    return {
      configured: true,
      data: { rows: [], brands: [], total: 0, page, pageSize },
      error: err instanceof Error ? err.message : "Failed to load shipments",
    };
  }
}

export async function listOpsInbox(limit = 60): Promise<
  QueryResult<OpsInboxItem[]>
> {
  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    return { configured: false, data: [], error: null };
  }

  try {
    const { data, error } = await supabase
      .from("conversations")
      .select(
        `
        id,awb,language,state,control_mode,outcome,needs_human,last_message_at,updated_at,
        shipments ( brand_name, reason_code, opted_out ),
        messages ( redacted_body, created_at )
      `
      )
      .order("updated_at", { ascending: false })
      .limit(Math.min(150, Math.max(1, limit)));

    if (error) {
      return { configured: true, data: [], error: error.message };
    }

    const items: OpsInboxItem[] = (data ?? []).map((row) => {
      const ship = Array.isArray(row.shipments)
        ? row.shipments[0]
        : row.shipments;
      const msgs = (row.messages ?? []) as Array<{
        redacted_body: string;
        created_at: string;
      }>;
      const latestMsg = [...msgs].sort((a, b) =>
        b.created_at.localeCompare(a.created_at)
      )[0];

      return {
        id: row.id as string,
        awb: row.awb as string,
        brandName: (ship?.brand_name ?? "Unknown") as string,
        reasonCode: (ship?.reason_code ?? "CUSTOMER_NOT_REACHABLE") as NdrReasonCode,
        language: row.language as SupportedLanguage,
        state: row.state as ConversationRow["state"],
        controlMode: row.control_mode as ConversationRow["control_mode"],
        outcome: (row.outcome ?? null) as ConversationRow["outcome"],
        needsHuman: Boolean(row.needs_human),
        optedOut: Boolean(ship?.opted_out),
        lastMessageAt: (row.last_message_at ?? null) as string | null,
        lastMessagePreview: latestMsg?.redacted_body ?? null,
        updatedAt: row.updated_at as string,
      };
    });

    return { configured: true, data: items, error: null };
  } catch (err) {
    return {
      configured: true,
      data: [],
      error: err instanceof Error ? err.message : "Failed to load inbox",
    };
  }
}

export async function getOpsConversationDetail(
  conversationId: string
): Promise<QueryResult<OpsConversationDetail | null>> {
  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    return { configured: false, data: null, error: null };
  }

  try {
    const { data: conv, error: convErr } = await supabase
      .from("conversations")
      .select("*")
      .eq("id", conversationId)
      .maybeSingle();

    if (convErr || !conv) {
      return { configured: true, data: null, error: convErr?.message ?? null };
    }

    const awb = conv.awb as string;
    const [shipRes, msgRes, evRes, wbRes] = await Promise.all([
      supabase
        .from("shipments")
        .select(SHIPMENT_SAFE_COLUMNS)
        .eq("awb", awb)
        .maybeSingle(),
      supabase
        .from("messages")
        .select(
          "id,conversation_id,direction,sender,body,redacted_body,language,intent,created_at"
        )
        .eq("conversation_id", conversationId)
        .order("created_at", { ascending: true }),
      supabase
        .from("shipment_events")
        .select("id,shipment_id,awb,source,event_type,detail_masked,metadata,occurred_at")
        .eq("awb", awb)
        .order("occurred_at", { ascending: true }),
      supabase
        .from("tms_writebacks")
        .select(
          "id,action,status,attempts,verified_via_readback,last_http_status,last_error,idempotency_key,updated_at"
        )
        .eq("awb", awb)
        .order("updated_at", { ascending: false }),
    ]);

    if (!shipRes.data) {
      return { configured: true, data: null, error: "Shipment not found" };
    }

    const writebacks: OpsWritebackSummary[] = (wbRes.data ?? []).map((w) => ({
      id: w.id as string,
      action: w.action as string,
      status: w.status as string,
      attempts: Number(w.attempts ?? 0),
      verifiedViaReadback: Boolean(w.verified_via_readback),
      lastHttpStatus: (w.last_http_status ?? null) as number | null,
      lastError: (w.last_error ?? null) as string | null,
      idempotencyKey: w.idempotency_key as string,
      updatedAt: w.updated_at as string,
    }));

    return {
      configured: true,
      error: null,
      data: {
        conversation: conv as unknown as ConversationRow,
        shipment: shipRes.data as unknown as ShipmentRow,
        messages: (msgRes.data ?? []) as unknown as MessageRow[],
        timeline: (evRes.data ?? []) as unknown as ShipmentEventRow[],
        writebacks,
      },
    };
  } catch (err) {
    return {
      configured: true,
      data: null,
      error: err instanceof Error ? err.message : "Failed to load conversation",
    };
  }
}

export async function getShipmentTimelineByAwb(awb: string): Promise<
  QueryResult<{
    shipment: ShipmentRow | null;
    events: ShipmentEventRow[];
    writebacks: OpsWritebackSummary[];
    latestConversationId: string | null;
  }>
> {
  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    return {
      configured: false,
      data: { shipment: null, events: [], writebacks: [], latestConversationId: null },
      error: null,
    };
  }

  try {
    const [shipRes, evRes, wbRes, convRes] = await Promise.all([
      supabase
        .from("shipments")
        .select(SHIPMENT_SAFE_COLUMNS)
        .eq("awb", awb)
        .maybeSingle(),
      supabase
        .from("shipment_events")
        .select("id,shipment_id,awb,source,event_type,detail_masked,metadata,occurred_at")
        .eq("awb", awb)
        .order("occurred_at", { ascending: true }),
      supabase
        .from("tms_writebacks")
        .select(
          "id,action,status,attempts,verified_via_readback,last_http_status,last_error,idempotency_key,updated_at"
        )
        .eq("awb", awb)
        .order("updated_at", { ascending: false }),
      supabase
        .from("conversations")
        .select("id")
        .eq("awb", awb)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    return {
      configured: true,
      error: shipRes.error?.message ?? null,
      data: {
        shipment: (shipRes.data ?? null) as unknown as ShipmentRow | null,
        events: (evRes.data ?? []) as unknown as ShipmentEventRow[],
        writebacks: (wbRes.data ?? []).map((w) => ({
          id: w.id as string,
          action: w.action as string,
          status: w.status as string,
          attempts: Number(w.attempts ?? 0),
          verifiedViaReadback: Boolean(w.verified_via_readback),
          lastHttpStatus: (w.last_http_status ?? null) as number | null,
          lastError: (w.last_error ?? null) as string | null,
          idempotencyKey: w.idempotency_key as string,
          updatedAt: w.updated_at as string,
        })),
        latestConversationId: (convRes.data?.id ?? null) as string | null,
      },
    };
  } catch (err) {
    return {
      configured: true,
      data: { shipment: null, events: [], writebacks: [], latestConversationId: null },
      error: err instanceof Error ? err.message : "Failed to load timeline",
    };
  }
}

export async function getRecentOperationalActivity(
  limit = 10
): Promise<QueryResult<ShipmentEventRow[]>> {
  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    return { configured: false, data: [], error: null };
  }
  try {
    const { data, error } = await supabase
      .from("shipment_events")
      .select("id,shipment_id,awb,source,event_type,detail_masked,metadata,occurred_at")
      .order("occurred_at", { ascending: false })
      .limit(limit);

    return {
      configured: true,
      data: (data ?? []) as unknown as ShipmentEventRow[],
      error: error?.message ?? null,
    };
  } catch (err) {
    return {
      configured: true,
      data: [],
      error: err instanceof Error ? err.message : "Failed to load activity",
    };
  }
}

export interface AttentionConversationItem {
  id: string;
  awb: string;
  state: string;
  controlMode: string;
  language: string;
  outcome: string | null;
  updatedAt: string;
  brandName: string;
  reasonCode: string;
}

export async function listAttentionItems(
  limit = 20
): Promise<QueryResult<AttentionConversationItem[]>> {
  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    return { configured: false, data: [], error: null };
  }
  try {
    const { data, error } = await supabase
      .from("conversations")
      .select("id,awb,state,control_mode,language,outcome,updated_at")
      .or("state.eq.ESCALATED_OPS,control_mode.eq.human")
      .order("updated_at", { ascending: false })
      .limit(limit);

    if (error) {
      return { configured: true, data: [], error: error.message };
    }

    const rows = data ?? [];
    const awbs = Array.from(new Set(rows.map((r) => r.awb as string)));
    const shipMap = new Map<string, { brand_name: string; reason_code: string }>();

    if (awbs.length > 0) {
      const { data: ships } = await supabase
        .from("shipments")
        .select("awb,brand_name,reason_code")
        .in("awb", awbs);
      for (const s of ships ?? []) {
        shipMap.set(s.awb as string, {
          brand_name: s.brand_name as string,
          reason_code: s.reason_code as string,
        });
      }
    }

    return {
      configured: true,
      error: null,
      data: rows.map((r) => {
        const s = shipMap.get(r.awb as string);
        return {
          id: r.id as string,
          awb: r.awb as string,
          state: r.state as string,
          controlMode: r.control_mode as string,
          language: r.language as string,
          outcome: (r.outcome ?? null) as string | null,
          updatedAt: r.updated_at as string,
          brandName: s?.brand_name ?? "—",
          reasonCode: s?.reason_code ?? "—",
        };
      }),
    };
  } catch (err) {
    return {
      configured: true,
      data: [],
      error: err instanceof Error ? err.message : "Failed to load attention queue",
    };
  }
}

/**
 * Lightweight shell metadata query (no full 2,000-row table scans on every nav click).
 */
export async function getShellMeta(): Promise<{
  pendingInterventions: number;
  brands: string[];
}> {
  const supabase = createSupabaseAdminClient();
  if (!supabase) return { pendingInterventions: 0, brands: [] };

  try {
    const [pendingRes, brandsRes] = await Promise.all([
      supabase
        .from("conversations")
        .select("id", { count: "exact", head: true })
        .or("needs_human.eq.true,control_mode.eq.human,state.eq.ESCALATED_OPS"),
      supabase
        .from("brand_configs")
        .select("brand_name")
        .order("brand_name", { ascending: true }),
    ]);

    return {
      pendingInterventions: pendingRes.count ?? 0,
      brands: (brandsRes.data ?? []).map((b) => b.brand_name as string),
    };
  } catch {
    return { pendingInterventions: 0, brands: [] };
  }
}
