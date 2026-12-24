import type { StoredConversation, StoredMessage } from "./types";

/**
 * Shared customer-chat DTO (never exposes customerPhone, customer_phone_hash,
 * API keys, or internal raw addresses from unrelated shipments).
 */
export interface PublicChatConversation {
  id: string;
  awb: string;
  brand: string;
  itemSummary: string;
  reasonCode: string;
  state: StoredConversation["state"];
  outcome: StoredConversation["outcome"];
  controlMode: StoredConversation["controlMode"];
  language: StoredConversation["language"];
  optedOut: boolean;
  needsHuman: boolean;
  messages: PublicChatMessage[];
}

export interface PublicChatMessage {
  id: string;
  direction: "inbound" | "outbound" | "system";
  sender: "customer" | "agent" | "human" | "system";
  text: string;
  intent: string | null;
  createdAt: string;
}

const globalForChat = globalThis as typeof globalThis & {
  __delliveryProcessedClientMsgs?: Map<
    string,
    { replyIds: string[]; expiresAt: number }
  >;
};

export function getProcessedClientMessageCache() {
  if (!globalForChat.__delliveryProcessedClientMsgs) {
    globalForChat.__delliveryProcessedClientMsgs = new Map();
  }
  return globalForChat.__delliveryProcessedClientMsgs;
}

export function serializeChatConversation(
  conv: StoredConversation,
  messages: StoredMessage[]
): PublicChatConversation {
  return {
    id: conv.id,
    awb: conv.awb,
    brand: conv.shipment.brand,
    itemSummary: conv.shipment.items.map((i) => `${i.name} ×${i.qty}`).join(", "),
    reasonCode: conv.shipment.reasonCode,
    state: conv.state,
    outcome: conv.outcome,
    controlMode: conv.controlMode,
    language: conv.language,
    optedOut: conv.shipment.optedOut,
    needsHuman: conv.needsHuman,
    messages: messages.map((m) => ({
      id: m.id,
      direction: m.direction,
      sender: m.sender,
      text: m.body,
      intent: m.intent,
      createdAt: m.createdAt,
    })),
  };
}
