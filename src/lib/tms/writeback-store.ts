import type { SupabaseClient } from "@supabase/supabase-js";
import type { TmsWriteSnapshot } from "@/lib/schemas/tms";
import type { TmsWriteAction } from "./idempotency";

export type WritebackStatus = "pending" | "sent" | "verified" | "failed";

export interface WritebackRecord {
  idempotencyKey: string;
  awb: string;
  action: TmsWriteAction;
  endpoint: string;
  requestPayload: Record<string, unknown>;
  status: WritebackStatus;
  attempts: number;
  lastHttpStatus: number | null;
  lastError: string | null;
  verifiedViaReadback: boolean;
  responseSnapshot: TmsWriteSnapshot | null;
  conversationId?: string | null;
}

export interface WritebackStore {
  getByIdempotencyKey(key: string): Promise<WritebackRecord | null>;
  saveAttempt(record: WritebackRecord): Promise<void>;
}

/**
 * Persists every TMS write attempt in Supabase `tms_writebacks`.
 * Takes a client factory so callers stay free of Next.js bundler-only imports.
 */
export class SupabaseWritebackStore implements WritebackStore {
  private readonly getClient: () => SupabaseClient | null;
  private readonly shipmentIdCache = new Map<string, string>();

  constructor(getClient: () => SupabaseClient | null) {
    this.getClient = getClient;
  }

  async getByIdempotencyKey(key: string): Promise<WritebackRecord | null> {
    const supabase = this.getClient();
    if (!supabase) return null;

    const { data, error } = await supabase
      .from("tms_writebacks")
      .select("*")
      .eq("idempotency_key", key)
      .maybeSingle();

    if (error || !data) return null;

    return {
      idempotencyKey: data.idempotency_key as string,
      awb: data.awb as string,
      action: data.action as TmsWriteAction,
      endpoint: data.endpoint as string,
      requestPayload: (data.request_payload ?? {}) as Record<string, unknown>,
      status: data.status as WritebackStatus,
      attempts: data.attempts as number,
      lastHttpStatus: (data.last_http_status ?? null) as number | null,
      lastError: (data.last_error ?? null) as string | null,
      verifiedViaReadback: Boolean(data.verified_via_readback),
      responseSnapshot: (data.response_snapshot ?? null) as TmsWriteSnapshot | null,
      conversationId: (data.conversation_id ?? null) as string | null,
    };
  }

  async saveAttempt(record: WritebackRecord): Promise<void> {
    const supabase = this.getClient();
    if (!supabase) return;

    let shipmentId = this.shipmentIdCache.get(record.awb);
    if (!shipmentId) {
      const { data: ship } = await supabase
        .from("shipments")
        .select("id")
        .eq("awb", record.awb)
        .maybeSingle();
      if (!ship?.id) return;
      shipmentId = ship.id as string;
      this.shipmentIdCache.set(record.awb, shipmentId);
    }

    await supabase.from("tms_writebacks").upsert(
      {
        shipment_id: shipmentId,
        conversation_id: record.conversationId ?? null,
        awb: record.awb,
        action: record.action,
        endpoint: record.endpoint,
        idempotency_key: record.idempotencyKey,
        request_payload: record.requestPayload,
        response_snapshot: record.responseSnapshot,
        status: record.status,
        attempts: record.attempts,
        last_http_status: record.lastHttpStatus,
        last_error: record.lastError,
        verified_via_readback: record.verifiedViaReadback,
        verified_at:
          record.status === "verified" ? new Date().toISOString() : null,
      },
      { onConflict: "idempotency_key" }
    );
  }
}

/**
 * In-memory writeback ledger for unit tests and standalone CLI verification.
 */
export class InMemoryWritebackStore implements WritebackStore {
  private readonly records = new Map<string, WritebackRecord>();

  async getByIdempotencyKey(key: string): Promise<WritebackRecord | null> {
    const existing = this.records.get(key);
    return existing ? { ...existing } : null;
  }

  async saveAttempt(record: WritebackRecord): Promise<void> {
    this.records.set(record.idempotencyKey, { ...record });
  }

  listAll(): WritebackRecord[] {
    return Array.from(this.records.values());
  }
}
