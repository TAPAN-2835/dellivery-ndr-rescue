import type {
  DeliverySlot,
  NdrReasonCode,
  PaymentMode,
  SupportedLanguage,
} from "@/lib/schemas/ndr";
import type { ConversationState } from "@/lib/schemas/conversation";

export interface BrandConfigRow {
  id: string;
  brand_name: string;
  tone: "warm_concise" | "formal" | "friendly";
  allowed_actions: string[];
  languages: string[];
  allow_discounts: boolean;
  allow_refund_promises: boolean;
  max_reminders: number;
  ops_contact: string;
  created_at: string;
  updated_at: string;
}

export interface ShipmentRow {
  id: string;
  ndr_id: string;
  awb: string;
  source: "pilot_import" | "tms_poll" | "tms_webhook" | "eval";
  tms_tenant_hash: string | null;
  brand_id: string | null;
  brand_name: string;
  reason_code: NdrReasonCode;
  courier_remark: string;
  attempt_no: number;
  attempted_at: string;
  payment_mode: PaymentMode;
  cod_amount: number;
  customer_name: string;
  customer_phone_masked: string;
  preferred_language: SupportedLanguage | null;
  address_line1: string;
  address_landmark: string | null;
  address_city: string;
  address_pincode: string;
  items: Array<{ sku: string; name: string; qty: number }>;
  tms_status:
    | "NDR"
    | "REATTEMPT_SCHEDULED"
    | "RTO_CONFIRMED"
    | "DELIVERED"
    | "UNKNOWN";
  ndr_status: "open" | "closed";
  next_attempt_date: string | null;
  next_attempt_slot: DeliverySlot | null;
  payment_link: string | null;
  opted_out: boolean;
  synced_at: string;
  created_at: string;
  updated_at: string;
}

export interface ConversationRow {
  id: string;
  shipment_id: string;
  awb: string;
  channel: "web" | "eval" | "whatsapp";
  state: ConversationState;
  control_mode: "ai" | "human";
  language: SupportedLanguage;
  pending_action: Record<string, unknown> | null;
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
  needs_human: boolean;
  reminder_count: number;
  assigned_ops_user_id: string | null;
  first_outbound_at: string | null;
  last_message_at: string | null;
  resolved_at: string | null;
  total_prompt_tokens: number;
  total_output_tokens: number;
  estimated_cost_inr: number;
  created_at: string;
  updated_at: string;
}

export interface MessageRow {
  id: string;
  conversation_id: string;
  direction: "inbound" | "outbound" | "system";
  sender: "customer" | "agent" | "human" | "system";
  body: string;
  redacted_body: string;
  language: SupportedLanguage | null;
  intent: string | null;
  created_at: string;
}

export interface ShipmentEventRow {
  id: string;
  shipment_id: string;
  awb: string;
  source: "tms" | "agent" | "ops" | "system" | "import";
  event_type: string;
  detail_masked: string;
  metadata: Record<string, unknown>;
  occurred_at: string;
}

export interface DashboardMetrics {
  totalShipments: number;
  openNdrs: number;
  contactedConversations: number;
  resolvedConversations: number;
  rescuedShipments: number;
  rescueRatePercent: number | null;
  pendingHumanInterventions: number;
  rtoCount: number;
  optedOutCount: number;
  avgTimeToResolveMinutes: number | null;
  reasonDistribution: Array<{ reasonCode: NdrReasonCode; count: number }>;
  brandCounts: Array<{ brandName: string; count: number }>;
}

export interface OpsShipmentListRow extends ShipmentRow {
  latestConversationId: string | null;
  contactStatus: "contacted" | "uncontacted";
  agentOutcome: ConversationRow["outcome"];
  controlMode: ConversationRow["control_mode"] | null;
  needsHuman: boolean;
}

export interface OpsInboxItem {
  id: string;
  awb: string;
  brandName: string;
  reasonCode: NdrReasonCode;
  language: SupportedLanguage;
  state: ConversationRow["state"];
  controlMode: ConversationRow["control_mode"];
  outcome: ConversationRow["outcome"];
  needsHuman: boolean;
  optedOut: boolean;
  lastMessageAt: string | null;
  lastMessagePreview: string | null;
  updatedAt: string;
}

export interface OpsWritebackSummary {
  id: string;
  action: string;
  status: string;
  attempts: number;
  verifiedViaReadback: boolean;
  lastHttpStatus: number | null;
  lastError: string | null;
  idempotencyKey: string;
  updatedAt: string;
}

export interface OpsConversationDetail {
  conversation: ConversationRow;
  shipment: ShipmentRow;
  messages: MessageRow[];
  timeline: ShipmentEventRow[];
  writebacks: OpsWritebackSummary[];
}

export interface QueryResult<T> {
  configured: boolean;
  data: T;
  error: string | null;
}
