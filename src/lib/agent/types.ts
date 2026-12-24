import { z } from "zod";
import {
  deliverySlotSchema,
  ndrReasonCodeSchema,
  supportedLanguageSchema,
  type DeliverySlot,
  type NdrReasonCode,
  type SupportedLanguage,
} from "@/lib/schemas/ndr";
import type { ConversationState } from "@/lib/schemas/conversation";
import type { TokenUsage } from "@/lib/cost/token-cost";

export const agentIntentSchema = z.enum([
  "provide_slot",
  "provide_address",
  "request_prepaid",
  "request_rto",
  "confirm",
  "reject_or_change",
  "ask_discount_or_refund",
  "off_topic",
  "abuse",
  "opt_out",
  "unclear",
]);

export type AgentIntent = z.infer<typeof agentIntentSchema>;

export const extractedSlotsSchema = z.object({
  day_offset: z.number().int().min(-30).max(30).nullable().optional(),
  date: z.string().nullable().optional(),
  slot: deliverySlotSchema.nullable().optional(),
  line1: z.string().nullable().optional(),
  landmark: z.string().nullable().optional(),
  city: z.string().nullable().optional(),
  pincode: z.string().nullable().optional(),
  rto_reason: z.string().nullable().optional(),
});

export type ExtractedSlots = z.infer<typeof extractedSlotsSchema>;

/**
 * Strict structured JSON output expected from Gemini NLU.
 * Validated server-side with Zod before the state machine inspects any field.
 */
export const nluOutputSchema = z.object({
  detected_language: supportedLanguageSchema,
  intent: agentIntentSchema,
  slots: extractedSlotsSchema.default({}),
  confidence: z.number().min(0).max(1).default(0.8),
  suggested_reply: z.string().min(1).max(600).optional(),
  reasoning_summary: z.string().max(300).default(""),
});

export type NluOutput = z.infer<typeof nluOutputSchema>;

export interface PendingActionDraft {
  action: "reattempt" | "address_update" | "prepaid" | "rto";
  // Reattempt
  date?: string;
  day_offset?: number;
  slot?: DeliverySlot;
  note?: string;
  // Address update
  line1?: string;
  landmark?: string;
  city?: string;
  pincode?: string;
  pincode_verified?: boolean;
  // RTO
  reason?: string;
}

export interface ShipmentContext {
  awb: string;
  ndrId: string;
  brand: string;
  reasonCode: NdrReasonCode;
  courierRemark: string;
  codAmount: number;
  customerName: string;
  customerPhone: string;
  preferredLanguage: SupportedLanguage | null;
  address: {
    line1: string;
    landmark?: string;
    city: string;
    pincode: string;
  };
  items: Array<{ sku: string; name: string; qty: number }>;
  optedOut: boolean;
}

export interface StoredMessage {
  id: string;
  conversationId: string;
  direction: "inbound" | "outbound" | "system";
  sender: "customer" | "agent" | "human" | "system";
  body: string;
  redactedBody: string;
  language: SupportedLanguage | null;
  intent: string | null;
  safetyFlags: Record<string, unknown>;
  promptTokens: number;
  outputTokens: number;
  latencyMs: number | null;
  createdAt: string;
}

export interface StoredConversation {
  id: string;
  awb: string;
  channel: "web" | "eval" | "whatsapp";
  state: ConversationState;
  controlMode: "ai" | "human";
  language: SupportedLanguage;
  pendingAction: PendingActionDraft | null;
  outcome:
    | "reattempt"
    | "address_update"
    | "prepaid"
    | "rto"
    | "no_reply"
    | "close_politely"
    | "opt_out"
    | "escalated"
    | null;
  needsHuman: boolean;
  reminderCount: number;
  firstOutboundAt: string | null;
  lastMessageAt: string | null;
  resolvedAt: string | null;
  totalPromptTokens: number;
  totalOutputTokens: number;
  estimatedCostInr: number;
  shipment: ShipmentContext;
  createdAt: string;
  updatedAt: string;
}

export interface LlmUnderstandRequest {
  reasonCode: NdrReasonCode;
  brand: string;
  city: string;
  codAmount: number;
  itemSummary: string;
  state: ConversationState;
  activeLanguage: SupportedLanguage;
  pendingAction: PendingActionDraft | null;
  recentTurns: Array<{ role: "customer" | "agent"; redactedText: string }>;
  redactedCustomerMessage: string;
  todayIst: string;
  validDatesIst: string[];
  knownPhone: string;
  storedAddressLine1: string;
}

export interface LlmUnderstandResult {
  nlu: NluOutput;
  usage: TokenUsage;
  latencyMs: number;
  model: string;
}

export interface LlmProvider {
  understand(req: LlmUnderstandRequest): Promise<LlmUnderstandResult>;
}

export const reasonCodeCheck = ndrReasonCodeSchema;
