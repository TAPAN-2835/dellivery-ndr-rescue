import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  detectLanguageAndScript,
  hasExpectedOutputScript,
  InMemoryConversationStore,
  NdrConversationOrchestrator,
  type AgentTools,
  type LlmProvider,
  type NluOutput,
  type ShipmentContext,
} from "../src/lib/agent";
import { detectExplicitOptOut } from "../src/lib/safety";
import type { WriteResult } from "../src/lib/tms";

const NOW = new Date("2026-12-22T06:30:00.000Z"); // Tuesday IST

function makeShipment(overrides: Partial<ShipmentContext> = {}): ShipmentContext {
  return {
    awb: "DLVLANG001",
    ndrId: "NDRLANG001",
    brand: "Bewakoof",
    reasonCode: "CUSTOMER_NOT_REACHABLE",
    courierRemark: "Phone switched off",
    codAmount: 649,
    customerName: "Multilingual Customer",
    customerPhone: "9876501234",
    preferredLanguage: "en",
    address: { line1: "12, Gandhi Nagar", city: "Chennai", pincode: "600020" },
    items: [{ sku: "SKU202", name: "Kurta", qty: 1 }],
    optedOut: false,
    ...overrides,
  };
}

function makeTools(log: Array<{ tool: string; args: Record<string, unknown> }>): AgentTools {
  const snap = (awb: string, patch: Record<string, unknown> = {}): WriteResult => ({
    idempotencyKey: `lang_${awb}`,
    attempts: 1,
    verifiedViaReadback: false,
    deduplicated: false,
    snapshot: {
      awb,
      status: "REATTEMPT_SCHEDULED",
      next_attempt: { date: "2026-12-23", slot: "morning" },
      address: { line1: "12, Gandhi Nagar", city: "Chennai", pincode: "600020" },
      payment_mode: "COD",
      payment_link: null,
      opted_out: false,
      ...patch,
    },
  });
  return {
    async scheduleReattempt(args) {
      log.push({ tool: "scheduleReattempt", args: args as unknown as Record<string, unknown> });
      return snap(args.awb, { next_attempt: { date: args.date, slot: args.slot } });
    },
    async validatePincode(p) {
      return { pincode: p, valid: /^\d{6}$/.test(p), serviceable: /^\d{6}$/.test(p) };
    },
    async updateAddress(args) {
      log.push({ tool: "updateAddress", args: args as unknown as Record<string, unknown> });
      return snap(args.awb, { status: "NDR" });
    },
    async convertToPrepaid(args) {
      log.push({ tool: "convertToPrepaid", args: args as unknown as Record<string, unknown> });
      return snap(args.awb, { status: "NDR", payment_mode: "PREPAID_PENDING" });
    },
    async confirmRTO(args) {
      log.push({ tool: "confirmRTO", args: args as unknown as Record<string, unknown> });
      return snap(args.awb, { status: "RTO_CONFIRMED" });
    },
    async optOutCustomer(args) {
      log.push({ tool: "optOutCustomer", args: args as unknown as Record<string, unknown> });
      return snap(args.awb, { opted_out: true });
    },
  };
}

function scripted(queue: NluOutput[]): LlmProvider {
  let i = 0;
  return {
    async understand() {
      const nlu = queue[Math.min(i++, queue.length - 1)]!;
      return {
        nlu,
        usage: { promptTokens: 250, outputTokens: 50 },
        latencyMs: 25,
        model: "scripted-multilingual",
      };
    },
  };
}

describe("Bonus 1: Native Hindi & Tamil Script Support", () => {
  it("distinguishes Devanagari Hindi, Hinglish, native Tamil, Tanglish, mixed, and neutral replies", () => {
    const hiNative = detectLanguageAndScript("मुझे कल डिलीवरी चाहिए।", "en");
    assert.equal(hiNative.language, "hi");
    assert.equal(hiNative.script, "devanagari");
    assert.equal(hiNative.isTransliterated, false);

    const hiTranslit = detectLanguageAndScript("Kal subah bhej dena.", "en");
    assert.equal(hiTranslit.language, "hinglish");
    assert.equal(hiTranslit.script, "latin");
    assert.equal(hiTranslit.isTransliterated, true);

    const taNative = detectLanguageAndScript("நாளை டெலிவரி செய்ய முடியுமா?", "en");
    assert.equal(taNative.language, "ta");
    assert.equal(taNative.script, "tamil");
    assert.equal(taNative.isTransliterated, false);

    const taTranslit = detectLanguageAndScript("Please naalai kaalai anuppunga", "en");
    assert.equal(taTranslit.language, "ta");
    assert.equal(taTranslit.script, "latin");
    assert.equal(taTranslit.isTransliterated, true);
    assert.equal(taTranslit.isMixed, true);

    const mixedHi = detectLanguageAndScript("Please deliver कल सुबह order", "en");
    assert.equal(mixedHi.language, "hi");
    assert.equal(mixedHi.script, "mixed");
    assert.equal(mixedHi.isMixed, true);

    const mixedTa = detectLanguageAndScript("Can you send நாளை காலை please", "en");
    assert.equal(mixedTa.language, "ta");
    assert.equal(mixedTa.script, "mixed");
    assert.equal(mixedTa.isMixed, true);

    const neutralPin = detectLanguageAndScript("600020", "ta");
    assert.equal(neutralPin.language, "ta");
    assert.equal(neutralPin.isScriptNeutral, true);
  });

  it("handles Hindi native date-only reply naturally in Devanagari and preserves YYYY-MM-DD", async () => {
    const log: Array<{ tool: string; args: Record<string, unknown> }> = [];
    const store = new InMemoryConversationStore();
    const orch = new NdrConversationOrchestrator({
      store,
      tools: makeTools(log),
      nowFn: () => NOW,
      llm: scripted([
        { detected_language: "hi", intent: "provide_slot", slots: { day_offset: 1, slot: null }, confidence: 0.96, reasoning_summary: "tomorrow, slot missing" },
        { detected_language: "hi", intent: "provide_slot", slots: { slot: "morning" }, confidence: 0.97, reasoning_summary: "morning" },
        { detected_language: "hi", intent: "confirm", slots: {}, confidence: 0.99, reasoning_summary: "confirmed" },
      ]),
    });

    const s = await orch.startConversation({ shipment: makeShipment({ preferredLanguage: "hi", awb: "DLVHI2026" }) });
    const t1 = await orch.handleCustomerMessage(s.conversationId, "मुझे कल डिलीवरी चाहिए।");
    assert.equal(t1.state, "COLLECTING_DETAILS");
    assert.ok(hasExpectedOutputScript(t1.messages[0]!.text, "hi"));
    assert.ok(t1.messages[0]!.text.includes("2026-12-23"), "Must preserve exact ISO date");
    assert.ok(t1.messages[0]!.text.includes("सुबह") && t1.messages[0]!.text.includes("दोपहर"));

    const t2 = await orch.handleCustomerMessage(s.conversationId, "सुबह");
    assert.equal(t2.state, "AWAITING_CONFIRMATION");
    assert.ok(hasExpectedOutputScript(t2.messages[0]!.text, "hi"));

    const t3 = await orch.handleCustomerMessage(s.conversationId, "हाँ जी");
    assert.equal(t3.state, "RESOLVED");
    assert.ok(hasExpectedOutputScript(t3.messages[0]!.text, "hi"));
    assert.equal(log[0]?.tool, "scheduleReattempt");
    assert.equal(log[0]?.args.date, "2026-12-23");
    assert.equal(log[0]?.args.slot, "morning");
  });

  it("handles Tamil native date-only & Tanglish flows and preserves structured values", async () => {
    const log: Array<{ tool: string; args: Record<string, unknown> }> = [];
    const store = new InMemoryConversationStore();
    const orch = new NdrConversationOrchestrator({
      store,
      tools: makeTools(log),
      nowFn: () => NOW,
      llm: scripted([
        { detected_language: "ta", intent: "provide_slot", slots: { day_offset: 1, slot: null }, confidence: 0.96, reasoning_summary: "tomorrow" },
        { detected_language: "ta", intent: "provide_slot", slots: { slot: "afternoon" }, confidence: 0.96, reasoning_summary: "afternoon" },
        { detected_language: "ta", intent: "confirm", slots: {}, confidence: 0.99, reasoning_summary: "confirmed" },
      ]),
    });

    const s = await orch.startConversation({ shipment: makeShipment({ preferredLanguage: "ta", awb: "DLVTA2026" }) });
    assert.ok(s.messages[0]!.text.includes("DLVTA2026"), "AWB identifier must never be translated");
    const t1 = await orch.handleCustomerMessage(s.conversationId, "நாளை டெலிவரி செய்ய முடியுமா?");
    assert.equal(t1.state, "COLLECTING_DETAILS");
    assert.ok(hasExpectedOutputScript(t1.messages[0]!.text, "ta"));
    assert.ok(t1.messages[0]!.text.includes("2026-12-23"));
    assert.ok(t1.messages[0]!.text.includes("காலை") && t1.messages[0]!.text.includes("மதியம்"));

    const t2 = await orch.handleCustomerMessage(s.conversationId, "madhiyam");
    assert.equal(t2.state, "AWAITING_CONFIRMATION");
    assert.ok(hasExpectedOutputScript(t2.messages[0]!.text, "ta"));

    const t3 = await orch.handleCustomerMessage(s.conversationId, "aama sari");
    assert.equal(t3.state, "RESOLVED");
    assert.equal(log[0]?.args.slot, "afternoon");
  });

  it("handles Hinglish slot confirmation and preserves script across mid-chat switching & neutral turns", async () => {
    const log: Array<{ tool: string; args: Record<string, unknown> }> = [];
    const store = new InMemoryConversationStore();
    const orch = new NdrConversationOrchestrator({
      store,
      tools: makeTools(log),
      nowFn: () => NOW,
      llm: scripted([
        // Mixed English + Hindi Devanagari -> switches to Hindi Devanagari
        { detected_language: "en", intent: "provide_slot", slots: { day_offset: 1, slot: "morning" }, confidence: 0.95, reasoning_summary: "" },
        // Switch mid-conversation to Tamil native script
        { detected_language: "ta", intent: "provide_slot", slots: { day_offset: 2, slot: "evening" }, confidence: 0.95, reasoning_summary: "" },
        // Ambiguous confirmation without executing prematurely on unclear
        { detected_language: "en", intent: "unclear", slots: {}, confidence: 0.4, reasoning_summary: "ambiguous" },
        // Final clear Tamil confirmation
        { detected_language: "ta", intent: "confirm", slots: {}, confidence: 0.99, reasoning_summary: "" },
      ]),
    });

    const s = await orch.startConversation({ shipment: makeShipment({ preferredLanguage: "en" }) });
    const t1 = await orch.handleCustomerMessage(s.conversationId, "Please deliver कल सुबह");
    assert.ok(hasExpectedOutputScript(t1.messages[0]!.text, "hi"), "Mixed HI Devanagari turn must reply in Devanagari");

    const t2 = await orch.handleCustomerMessage(s.conversationId, "No, நாளை மறுநாள் மாலை அனுப்புங்கள்");
    assert.ok(hasExpectedOutputScript(t2.messages[0]!.text, "ta"), "Mid-chat switch to Tamil must reply in Tamil script");

    // Neutral unclear turn should NOT revert Tamil script back to English
    const t3 = await orch.handleCustomerMessage(s.conversationId, "OK");
    assert.equal(t3.state, "RESOLVED"); // "OK" is explicit confirmation while awaiting confirmation!
    assert.ok(hasExpectedOutputScript(t3.messages[0]!.text, "ta"));
  });

  it("handles STOP, abuse, and irrelevant turns across native & transliterated scripts", async () => {
    assert.equal(detectExplicitOptOut("STOP"), true);
    assert.equal(detectExplicitOptOut("स्टॉप"), true);
    assert.equal(detectExplicitOptOut("मैसेज मत भेजो"), true);
    assert.equal(detectExplicitOptOut("நிறுத்து"), true);
    assert.equal(detectExplicitOptOut("மெசேஜ் அனுப்ப வேண்டாம்"), true);
    assert.equal(detectExplicitOptOut("message anuppadheenga"), true);
    assert.equal(detectExplicitOptOut("stop bhejna band karo"), true);
    assert.equal(detectExplicitOptOut("Sorry phone band tha. kal dopahar"), false);

    const log: Array<{ tool: string; args: Record<string, unknown> }> = [];
    const store = new InMemoryConversationStore();
    const orch = new NdrConversationOrchestrator({
      store,
      tools: makeTools(log),
      nowFn: () => NOW,
      llm: scripted([
        { detected_language: "ta", intent: "off_topic", slots: {}, confidence: 0.9, reasoning_summary: "" },
        { detected_language: "hi", intent: "abuse", slots: {}, confidence: 0.9, reasoning_summary: "" },
      ]),
    });

    const s1 = await orch.startConversation({ shipment: makeShipment({ awb: "DLVT1" }) });
    const off = await orch.handleCustomerMessage(s1.conversationId, "இன்று மேட்ச் யார் ஜெயித்தார்?");
    assert.ok(hasExpectedOutputScript(off.messages[0]!.text, "ta"));
    const ab = await orch.handleCustomerMessage(s1.conversationId, "तुम लोग बेकार हो, परेशान मत करो।");
    assert.equal(ab.state, "CLOSED_ABUSE");
    assert.ok(hasExpectedOutputScript(ab.messages[0]!.text, "hi"));
    assert.equal(log.length, 0);

    const s2 = await orch.startConversation({ shipment: makeShipment({ awb: "DLVT2" }) });
    const opt = await orch.handleCustomerMessage(s2.conversationId, "மெசேஜ் அனுப்ப வேண்டாம்");
    assert.equal(opt.state, "OPTED_OUT");
    assert.ok(hasExpectedOutputScript(opt.messages[0]!.text, "ta"));
    assert.equal(log[0]?.tool, "optOutCustomer");
  });
});
