import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  InMemoryConversationStore,
  NdrConversationOrchestrator,
  type AgentTools,
  type LlmProvider,
  type NluOutput,
  type ShipmentContext,
} from "../src/lib/agent";
import {
  getProcessedClientMessageCache,
  serializeChatConversation,
} from "../src/lib/agent/chat-dto";
import type { WriteResult } from "../src/lib/tms";

const NOW = new Date("2026-12-22T06:30:00.000Z");

function shipment(overrides: Partial<ShipmentContext>): ShipmentContext {
  return {
    awb: "DLVCHAT001",
    ndrId: "NDRCHAT001",
    brand: "Plum",
    reasonCode: "CUSTOMER_NOT_REACHABLE",
    courierRemark: "Phone switched off",
    codAmount: 799,
    customerName: "Ananya Verma",
    customerPhone: "9811122233",
    preferredLanguage: "en",
    address: { line1: "12, Park Street", city: "Mumbai", pincode: "400021" },
    items: [{ sku: "SKU100", name: "Face wash", qty: 1 }],
    optedOut: false,
    ...overrides,
  };
}

function fakeWrite(awb: string, patch: Record<string, unknown>): WriteResult {
  return {
    idempotencyKey: `key_${awb}`,
    attempts: 1,
    verifiedViaReadback: false,
    deduplicated: false,
    snapshot: {
      awb,
      status: "REATTEMPT_SCHEDULED",
      next_attempt: { date: "2026-12-23", slot: "evening" },
      address: { line1: "12, Park Street", city: "Mumbai", pincode: "400021" },
      payment_mode: "COD",
      payment_link: null,
      opted_out: false,
      ...patch,
    },
  };
}

function mockTools(): AgentTools {
  return {
    async scheduleReattempt(args) {
      return fakeWrite(args.awb, {
        status: "REATTEMPT_SCHEDULED",
        next_attempt: { date: args.date, slot: args.slot },
      });
    },
    async validatePincode(pincode) {
      return {
        pincode,
        valid: /^\d{6}$/.test(pincode),
        serviceable: /^\d{6}$/.test(pincode) && pincode !== "999999",
      };
    },
    async updateAddress(args) {
      return fakeWrite(args.awb, {
        status: "NDR",
        address: {
          line1: args.line1,
          landmark: args.landmark,
          city: args.city,
          pincode: args.pincode,
        },
      });
    },
    async convertToPrepaid(args) {
      return fakeWrite(args.awb, {
        status: "NDR",
        payment_mode: "PREPAID_PENDING",
        payment_link: `https://pay.dellivery.example/${args.awb}`,
      });
    },
    async confirmRTO(args) {
      return fakeWrite(args.awb, { status: "RTO_CONFIRMED" });
    },
    async optOutCustomer(args) {
      return fakeWrite(args.awb, { opted_out: true });
    },
  };
}

function scripted(items: NluOutput[]): LlmProvider {
  let i = 0;
  return {
    async understand() {
      const nlu = items[Math.min(i++, items.length - 1)]!;
      return {
        nlu,
        usage: { promptTokens: 320, outputTokens: 60 },
        latencyMs: 35,
        model: "scripted-chat",
      };
    },
  };
}

describe("Customer Chat Scenarios (EN / HI / Hinglish / TA)", () => {
  it("runs realistic multi-turn flows and hides customer phone in serialized DTO", async () => {
    const store = new InMemoryConversationStore();
    const orch = new NdrConversationOrchestrator({
      store,
      tools: mockTools(),
      nowFn: () => NOW,
      llm: scripted([
        // English address update (5-digit -> 6-digit -> confirm)
        {
          detected_language: "en",
          intent: "provide_address",
          slots: {
            line1: "Flat 302, Shanti Apartments",
            landmark: "SBI ATM",
            pincode: "56003",
          },
          confidence: 0.95,
          reasoning_summary: "short pincode",
        },
        {
          detected_language: "en",
          intent: "provide_address",
          slots: { pincode: "560038" },
          confidence: 0.95,
          reasoning_summary: "fixed pincode",
        },
        {
          detected_language: "en",
          intent: "confirm",
          slots: {},
          confidence: 0.99,
          reasoning_summary: "confirm",
        },
      ]),
    });

    const s = await orch.startConversation({
      channel: "web",
      shipment: shipment({
        awb: "DLVEN1",
        reasonCode: "ADDRESS_ISSUE",
        preferredLanguage: "en",
      }),
    });
    await orch.handleCustomerMessage(
      s.conversationId,
      "Flat 302, Shanti Apartments, near SBI ATM, 56003"
    );
    await orch.handleCustomerMessage(s.conversationId, "Sorry, 560038");
    const done = await orch.handleCustomerMessage(s.conversationId, "Yes, correct");
    assert.equal(done.state, "RESOLVED");
    assert.equal(done.outcome, "address_update");

    const conv = await store.getConversation(s.conversationId);
    const msgs = await store.getMessages(s.conversationId);
    const dto = serializeChatConversation(conv!, msgs);

    assert.equal(dto.messages.length, 7); // opener + 3 customer + 3 agent
    assert.equal(dto.messages.at(-1)?.intent, "address_verified");
    assert.ok(!JSON.stringify(dto).includes("9811122233"), "Phone must never be serialized to chat UI");
  });

  it("supports Hindi, Hinglish, and Tamil customer journeys end-to-end", async () => {
    const store = new InMemoryConversationStore();
    const orch = new NdrConversationOrchestrator({
      store,
      tools: mockTools(),
      nowFn: () => NOW,
      llm: scripted([
        // Hindi reattempt
        { detected_language: "hi", intent: "provide_slot", slots: { day_offset: 1, slot: "evening" }, confidence: 0.95, reasoning_summary: "" },
        { detected_language: "hi", intent: "confirm", slots: {}, confidence: 0.99, reasoning_summary: "" },
        // Hinglish prepaid
        { detected_language: "hinglish", intent: "request_prepaid", slots: {}, confidence: 0.95, reasoning_summary: "" },
        { detected_language: "hinglish", intent: "confirm", slots: {}, confidence: 0.99, reasoning_summary: "" },
        // Tamil RTO
        { detected_language: "ta", intent: "request_rto", slots: { rto_reason: "not ordered" }, confidence: 0.95, reasoning_summary: "" },
        { detected_language: "ta", intent: "confirm", slots: {}, confidence: 0.99, reasoning_summary: "" },
      ]),
    });

    // Hindi
    const hi = await orch.startConversation({
      channel: "web",
      shipment: shipment({ awb: "DLVHI9", reasonCode: "CUSTOMER_NOT_REACHABLE", preferredLanguage: "hi" }),
    });
    await orch.handleCustomerMessage(hi.conversationId, "कल शाम को भेज दीजिए।");
    const hiDone = await orch.handleCustomerMessage(hi.conversationId, "हाँ, सही है");
    assert.equal(hiDone.outcome, "reattempt");

    // Hinglish
    const hg = await orch.startConversation({
      channel: "web",
      shipment: shipment({ awb: "DLVHG9", reasonCode: "COD_NOT_READY", preferredLanguage: null }),
    });
    await orch.handleCustomerMessage(hg.conversationId, "UPI link bhej do, abhi pay karta hoon");
    const hgDone = await orch.handleCustomerMessage(hg.conversationId, "Haan sahi hai");
    assert.equal(hgDone.outcome, "prepaid");
    assert.ok(hgDone.messages[0]!.text.includes("https://pay.dellivery.example/DLVHG9"));

    // Tamil
    const ta = await orch.startConversation({
      channel: "web",
      shipment: shipment({ awb: "DLVTA9", reasonCode: "CUSTOMER_REFUSED", preferredLanguage: "ta" }),
    });
    await orch.handleCustomerMessage(ta.conversationId, "நான் இதை ஆர்டர் செய்யவில்லை. ரத்து செய்யுங்கள்.");
    const taDone = await orch.handleCustomerMessage(ta.conversationId, "ஆம், சரி");
    assert.equal(taDone.outcome, "rto");
  });

  it("tracks clientMessageId cache keys to prevent duplicate submissions", () => {
    const cache = getProcessedClientMessageCache();
    const key = "conv-123:msg-abc";
    cache.set(key, { replyIds: [], expiresAt: Date.now() + 60_000 });
    assert.ok(cache.get(key)!.expiresAt > Date.now());
  });
});
