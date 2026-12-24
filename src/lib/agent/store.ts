import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  StoredConversation,
  StoredMessage,
} from "./types";
import type { GoldAction } from "@/lib/schemas/conversation";

export interface ConversationStore {
  createConversation(conv: StoredConversation): Promise<StoredConversation>;
  getConversation(id: string): Promise<StoredConversation | null>;
  updateConversation(conv: StoredConversation): Promise<void>;
  appendMessage(msg: StoredMessage): Promise<void>;
  getMessages(conversationId: string): Promise<StoredMessage[]>;
  recordEvent(params: {
    awb: string;
    source: "tms" | "agent" | "ops" | "system";
    eventType: string;
    detailMasked: string;
    metadata?: Record<string, unknown>;
    dedupeKey?: string;
  }): Promise<void>;
  recordOutcome(params: {
    conversationId: string;
    awb: string;
    action: GoldAction;
    structuredPayload: Record<string, unknown>;
    confirmedByCustomer: boolean;
    validationStatus: "valid" | "rejected" | "pending";
    rejectionReason?: string;
    confidence?: number;
  }): Promise<void>;
  recordOptOut(params: {
    phone: string;
    awb: string;
    conversationId: string;
    triggerMasked: string;
    tmsSynced: boolean;
  }): Promise<void>;
  isPhoneOptedOut(phone: string): Promise<boolean>;
  recordReminder(params: {
    conversationId: string;
    awb: string;
    status: "sent" | "cancelled";
  }): Promise<void>;
}

function hashPhone(phone: string): string {
  const salt = process.env.APP_ENCRYPTION_KEY ?? "dellivery-pilot-phone-salt";
  return crypto.createHash("sha256").update(`${salt}:${phone}`).digest("hex");
}

/**
 * In-memory conversation store used by unit tests and ephemeral eval sessions
 * when Supabase credentials are not configured.
 */
export class InMemoryConversationStore implements ConversationStore {
  private readonly conversations = new Map<string, StoredConversation>();
  private readonly messages = new Map<string, StoredMessage[]>();
  private readonly events: Array<{
    awb: string;
    source: string;
    eventType: string;
    detailMasked: string;
    metadata?: Record<string, unknown>;
  }> = [];
  private readonly outcomes: Array<{
    conversationId: string;
    awb: string;
    action: GoldAction;
    structuredPayload: Record<string, unknown>;
    confirmedByCustomer: boolean;
    validationStatus: string;
  }> = [];
  private readonly optedOutPhones = new Set<string>();
  private readonly reminders = new Map<string, number>();

  async createConversation(conv: StoredConversation): Promise<StoredConversation> {
    this.conversations.set(conv.id, structuredClone(conv));
    this.messages.set(conv.id, []);
    return structuredClone(conv);
  }

  async getConversation(id: string): Promise<StoredConversation | null> {
    const c = this.conversations.get(id);
    return c ? structuredClone(c) : null;
  }

  async updateConversation(conv: StoredConversation): Promise<void> {
    this.conversations.set(conv.id, structuredClone(conv));
  }

  async appendMessage(msg: StoredMessage): Promise<void> {
    const arr = this.messages.get(msg.conversationId) ?? [];
    arr.push(structuredClone(msg));
    this.messages.set(msg.conversationId, arr);
  }

  async getMessages(conversationId: string): Promise<StoredMessage[]> {
    return structuredClone(this.messages.get(conversationId) ?? []);
  }

  async recordEvent(params: {
    awb: string;
    source: "tms" | "agent" | "ops" | "system";
    eventType: string;
    detailMasked: string;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    this.events.push(params);
  }

  async recordOutcome(params: {
    conversationId: string;
    awb: string;
    action: GoldAction;
    structuredPayload: Record<string, unknown>;
    confirmedByCustomer: boolean;
    validationStatus: "valid" | "rejected" | "pending";
  }): Promise<void> {
    this.outcomes.push(params);
  }

  async recordOptOut(params: { phone: string }): Promise<void> {
    this.optedOutPhones.add(hashPhone(params.phone));
  }

  async isPhoneOptedOut(phone: string): Promise<boolean> {
    return this.optedOutPhones.has(hashPhone(phone));
  }

  async recordReminder(params: { conversationId: string }): Promise<void> {
    this.reminders.set(
      params.conversationId,
      (this.reminders.get(params.conversationId) ?? 0) + 1
    );
  }

  getEventsForAwb(awb: string) {
    return this.events.filter((e) => e.awb === awb);
  }

  getOutcomesForConversation(conversationId: string) {
    return this.outcomes.filter((o) => o.conversationId === conversationId);
  }
}

/**
 * Supabase-backed persistence store for conversations, messages, timeline
 * events, structured agent outcomes, opt-outs, and reminders.
 */
export class SupabaseConversationStore implements ConversationStore {
  private readonly getClient: () => SupabaseClient | null;
  private readonly shipmentIdCache = new Map<string, string>();
  private readonly fallback = new InMemoryConversationStore();

  constructor(getClient: () => SupabaseClient | null) {
    this.getClient = getClient;
  }

  private async ensureShipmentId(
    supabase: SupabaseClient,
    awb: string
  ): Promise<string | null> {
    const cached = this.shipmentIdCache.get(awb);
    if (cached) return cached;
    const { data } = await supabase
      .from("shipments")
      .select("id")
      .eq("awb", awb)
      .maybeSingle();
    if (!data?.id) return null;
    this.shipmentIdCache.set(awb, data.id as string);
    return data.id as string;
  }

  async createConversation(conv: StoredConversation): Promise<StoredConversation> {
    await this.fallback.createConversation(conv);
    const supabase = this.getClient();
    if (!supabase) return conv;

    const ship = conv.shipment;
    // Ensure shipment exists before creating FK conversation row
    await supabase.from("shipments").upsert(
      {
        ndr_id: ship.ndrId,
        awb: ship.awb,
        source: conv.channel === "eval" ? "eval" : "tms_poll",
        brand_name: ship.brand,
        reason_code: ship.reasonCode,
        courier_remark: ship.courierRemark,
        attempt_no: 1,
        attempted_at: conv.createdAt,
        payment_mode: "COD",
        cod_amount: ship.codAmount,
        customer_name: ship.customerName,
        customer_phone: ship.customerPhone,
        customer_phone_hash: hashPhone(ship.customerPhone),
        customer_phone_masked: `${ship.customerPhone.slice(0, 2)}******${ship.customerPhone.slice(-2)}`,
        preferred_language: ship.preferredLanguage,
        address_line1: ship.address.line1,
        address_landmark: ship.address.landmark ?? null,
        address_city: ship.address.city,
        address_pincode: ship.address.pincode,
        items: ship.items,
        opted_out: ship.optedOut,
      },
      { onConflict: "awb", ignoreDuplicates: true }
    );

    const shipmentId = await this.ensureShipmentId(supabase, conv.awb);
    if (!shipmentId) return conv;

    await supabase.from("conversations").insert({
      id: conv.id,
      shipment_id: shipmentId,
      awb: conv.awb,
      channel: conv.channel,
      state: conv.state,
      control_mode: conv.controlMode,
      language: conv.language,
      pending_action: conv.pendingAction,
      outcome: conv.outcome,
      needs_human: conv.needsHuman,
      reminder_count: conv.reminderCount,
      first_outbound_at: conv.firstOutboundAt,
      last_message_at: conv.lastMessageAt,
      resolved_at: conv.resolvedAt,
      total_prompt_tokens: conv.totalPromptTokens,
      total_output_tokens: conv.totalOutputTokens,
      estimated_cost_inr: conv.estimatedCostInr,
    });

    return conv;
  }

  async getConversation(id: string): Promise<StoredConversation | null> {
    const supabase = this.getClient();
    if (supabase) {
      const { data, error } = await supabase
        .from("conversations")
        .select(
          `
          id,awb,channel,state,control_mode,language,pending_action,outcome,
          needs_human,reminder_count,first_outbound_at,last_message_at,resolved_at,
          total_prompt_tokens,total_output_tokens,estimated_cost_inr,created_at,updated_at,
          shipments (
            awb,ndr_id,brand_name,reason_code,courier_remark,cod_amount,
            customer_name,customer_phone,preferred_language,
            address_line1,address_landmark,address_city,address_pincode,
            items,opted_out
          )
        `
        )
        .eq("id", id)
        .maybeSingle();

      if (!error && data && data.shipments) {
        const shipRaw = Array.isArray(data.shipments)
          ? data.shipments[0]
          : data.shipments;
        if (shipRaw) {
          const conv: StoredConversation = {
            id: data.id as string,
            awb: data.awb as string,
            channel: data.channel as StoredConversation["channel"],
            state: data.state as StoredConversation["state"],
            controlMode: data.control_mode as StoredConversation["controlMode"],
            language: data.language as StoredConversation["language"],
            pendingAction: (data.pending_action ?? null) as StoredConversation["pendingAction"],
            outcome: (data.outcome ?? null) as StoredConversation["outcome"],
            needsHuman: Boolean(data.needs_human),
            reminderCount: Number(data.reminder_count ?? 0),
            firstOutboundAt: (data.first_outbound_at ?? null) as string | null,
            lastMessageAt: (data.last_message_at ?? null) as string | null,
            resolvedAt: (data.resolved_at ?? null) as string | null,
            totalPromptTokens: Number(data.total_prompt_tokens ?? 0),
            totalOutputTokens: Number(data.total_output_tokens ?? 0),
            estimatedCostInr: Number(data.estimated_cost_inr ?? 0),
            createdAt: data.created_at as string,
            updatedAt: data.updated_at as string,
            shipment: {
              awb: shipRaw.awb as string,
              ndrId: shipRaw.ndr_id as string,
              brand: shipRaw.brand_name as string,
              reasonCode: shipRaw.reason_code as StoredConversation["shipment"]["reasonCode"],
              courierRemark: (shipRaw.courier_remark ?? "") as string,
              codAmount: Number(shipRaw.cod_amount ?? 0),
              customerName: shipRaw.customer_name as string,
              customerPhone: shipRaw.customer_phone as string,
              preferredLanguage: (shipRaw.preferred_language ?? null) as StoredConversation["shipment"]["preferredLanguage"],
              address: {
                line1: shipRaw.address_line1 as string,
                landmark: (shipRaw.address_landmark ?? undefined) as string | undefined,
                city: shipRaw.address_city as string,
                pincode: shipRaw.address_pincode as string,
              },
              items: (shipRaw.items ?? []) as StoredConversation["shipment"]["items"],
              optedOut: Boolean(shipRaw.opted_out),
            },
          };
          return conv;
        }
      }
    }

    return this.fallback.getConversation(id);
  }

  async updateConversation(conv: StoredConversation): Promise<void> {
    await this.fallback.updateConversation(conv);
    const supabase = this.getClient();
    if (!supabase) return;

    await supabase
      .from("conversations")
      .update({
        state: conv.state,
        control_mode: conv.controlMode,
        language: conv.language,
        pending_action: conv.pendingAction,
        outcome: conv.outcome,
        needs_human: conv.needsHuman,
        reminder_count: conv.reminderCount,
        first_outbound_at: conv.firstOutboundAt,
        last_message_at: conv.lastMessageAt,
        resolved_at: conv.resolvedAt,
        total_prompt_tokens: conv.totalPromptTokens,
        total_output_tokens: conv.totalOutputTokens,
        estimated_cost_inr: conv.estimatedCostInr,
      })
      .eq("id", conv.id);
  }

  async appendMessage(msg: StoredMessage): Promise<void> {
    await this.fallback.appendMessage(msg);
    const supabase = this.getClient();
    if (!supabase) return;

    await supabase.from("messages").insert({
      id: msg.id,
      conversation_id: msg.conversationId,
      direction: msg.direction,
      sender: msg.sender,
      body: msg.body,
      redacted_body: msg.redactedBody,
      language: msg.language,
      intent: msg.intent,
      safety_flags: msg.safetyFlags,
      prompt_tokens: msg.promptTokens,
      output_tokens: msg.outputTokens,
      latency_ms: msg.latencyMs,
    });
  }

  async getMessages(conversationId: string): Promise<StoredMessage[]> {
    const supabase = this.getClient();
    if (supabase) {
      const { data, error } = await supabase
        .from("messages")
        .select("*")
        .eq("conversation_id", conversationId)
        .order("created_at", { ascending: true });

      if (!error && data && data.length > 0) {
        return data.map((row) => ({
          id: row.id as string,
          conversationId: row.conversation_id as string,
          direction: row.direction as StoredMessage["direction"],
          sender: row.sender as StoredMessage["sender"],
          body: row.body as string,
          redactedBody: row.redacted_body as string,
          language: (row.language ?? null) as StoredMessage["language"],
          intent: (row.intent ?? null) as string | null,
          safetyFlags: (row.safety_flags ?? {}) as Record<string, unknown>,
          promptTokens: Number(row.prompt_tokens ?? 0),
          outputTokens: Number(row.output_tokens ?? 0),
          latencyMs: (row.latency_ms ?? null) as number | null,
          createdAt: row.created_at as string,
        }));
      }
    }

    return this.fallback.getMessages(conversationId);
  }

  async recordEvent(params: {
    awb: string;
    source: "tms" | "agent" | "ops" | "system";
    eventType: string;
    detailMasked: string;
    metadata?: Record<string, unknown>;
    dedupeKey?: string;
  }): Promise<void> {
    await this.fallback.recordEvent(params);
    const supabase = this.getClient();
    if (!supabase) return;
    const shipmentId = await this.ensureShipmentId(supabase, params.awb);
    if (!shipmentId) return;

    await supabase.from("shipment_events").upsert(
      {
        shipment_id: shipmentId,
        awb: params.awb,
        source: params.source,
        event_type: params.eventType,
        detail_masked: params.detailMasked,
        metadata: params.metadata ?? {},
        dedupe_key: params.dedupeKey ?? null,
      },
      params.dedupeKey
        ? { onConflict: "dedupe_key", ignoreDuplicates: true }
        : undefined
    );
  }

  async recordOutcome(params: {
    conversationId: string;
    awb: string;
    action: GoldAction;
    structuredPayload: Record<string, unknown>;
    confirmedByCustomer: boolean;
    validationStatus: "valid" | "rejected" | "pending";
    rejectionReason?: string;
    confidence?: number;
  }): Promise<void> {
    await this.fallback.recordOutcome(params);
    const supabase = this.getClient();
    if (!supabase) return;
    const shipmentId = await this.ensureShipmentId(supabase, params.awb);
    if (!shipmentId) return;

    await supabase.from("agent_outcomes").insert({
      conversation_id: params.conversationId,
      shipment_id: shipmentId,
      action: params.action,
      structured_payload: params.structuredPayload,
      confirmed_by_customer: params.confirmedByCustomer,
      validation_status: params.validationStatus,
      rejection_reason: params.rejectionReason ?? null,
      confidence: params.confidence ?? null,
    });
  }

  async recordOptOut(params: {
    phone: string;
    awb: string;
    conversationId: string;
    triggerMasked: string;
    tmsSynced: boolean;
  }): Promise<void> {
    await this.fallback.recordOptOut(params);
    const supabase = this.getClient();
    if (!supabase) return;
    const shipmentId = await this.ensureShipmentId(supabase, params.awb);
    const phoneHash = hashPhone(params.phone);

    await supabase.from("opt_outs").upsert(
      {
        phone_hash: phoneHash,
        awb: params.awb,
        shipment_id: shipmentId,
        conversation_id: params.conversationId,
        source: "customer_message",
        trigger_phrase_masked: params.triggerMasked,
        tms_synced: params.tmsSynced,
      },
      { onConflict: "phone_hash" }
    );

    if (shipmentId) {
      await supabase
        .from("shipments")
        .update({ opted_out: true })
        .eq("id", shipmentId);
    }
  }

  async isPhoneOptedOut(phone: string): Promise<boolean> {
    if (await this.fallback.isPhoneOptedOut(phone)) return true;
    const supabase = this.getClient();
    if (!supabase) return false;
    const { data } = await supabase
      .from("opt_outs")
      .select("id")
      .eq("phone_hash", hashPhone(phone))
      .maybeSingle();
    return Boolean(data?.id);
  }

  async recordReminder(params: {
    conversationId: string;
    awb: string;
    status: "sent" | "cancelled";
  }): Promise<void> {
    await this.fallback.recordReminder(params);
    const supabase = this.getClient();
    if (!supabase) return;
    const shipmentId = await this.ensureShipmentId(supabase, params.awb);
    if (!shipmentId) return;

    await supabase.from("agent_reminders").upsert(
      {
        conversation_id: params.conversationId,
        shipment_id: shipmentId,
        reminder_no: 1,
        status: params.status,
        scheduled_for: new Date().toISOString(),
        sent_at: params.status === "sent" ? new Date().toISOString() : null,
      },
      { onConflict: "conversation_id,reminder_no" }
    );
  }
}
