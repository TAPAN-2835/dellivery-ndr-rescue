import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  hasExpectedOutputScript,
  InMemoryConversationStore,
  NdrConversationOrchestrator,
  type AgentTools,
  type ShipmentContext,
} from "../src/lib/agent";
import {
  normalizeBrandPolicy,
  resolveEffectiveBrandPolicy,
  type BrandPolicy,
} from "../src/lib/brands/config";
import {
  PincodeServiceabilityService,
  TmsTimeoutError,
  type WriteResult,
} from "../src/lib/tms";
import { checkVoiceCallEligibility } from "../src/lib/voice";
import {
  computeAdvancedAnalytics,
  generateAnalyticsCsv,
} from "../src/lib/analytics/engine";

const NOW = new Date("2026-12-22T06:30:00.000Z"); // 12:00 IST (within calling hours)

const BRAND_A = normalizeBrandPolicy({
  brand_name: "Brand A",
  display_name: "Brand A Express",
  tone: "friendly",
  languages: ["en", "hi", "hinglish"],
  allowed_actions: ["reattempt", "address_update", "prepaid"],
  disabled_actions: ["rto"],
  greeting_template: "Hi! 699 orders get fast help from {brand}.", // includes '699' to verify zero template corruption!
  voice_fallback_enabled: true,
  ops_contact: "Brand A Desk",
  is_active: true,
});

const BRAND_B = normalizeBrandPolicy({
  brand_name: "Brand B",
  display_name: "Brand B Luxe",
  tone: "formal",
  languages: ["en", "ta"],
  allowed_actions: ["reattempt", "address_update"],
  disabled_actions: ["prepaid"],
  voice_fallback_enabled: false,
  ops_contact: "Brand B Concierge",
  is_active: true,
});

const BRAND_C = normalizeBrandPolicy({
  brand_name: "Brand C",
  tone: "warm_concise",
  languages: ["en", "hi"],
  allowed_actions: ["reattempt", "address_update"],
  voice_fallback_enabled: true,
  is_active: false, // inactive -> should fall back cleanly to defaults
});

const BRANDS = new Map<string, BrandPolicy>([
  ["brand a", BRAND_A],
  ["brand b", BRAND_B],
  ["brand c", BRAND_C],
]);

describe("Final Bonus Integration (Bonus 1 + 2 + 3 + 4 + 5)", () => {
  it("runs Tamil native + Brand B + pincode rejection/verification + voice disabled + verified analytics + PII-safe CSV", async () => {
    const tmsWrites: Array<{ awb: string; action: string; status: string; idempotency_key: string }> = [];
    const store = new InMemoryConversationStore();
    const pincodeSvc = new PincodeServiceabilityService({
      ttlMs: 60_000,
      checkFn: async (pin) => {
        if (pin === "600099") throw new TmsTimeoutError("/v1/pincodes/600099", 2000);
        return { pincode: pin, valid: true, serviceable: pin === "600020" };
      },
    });

    const tools: AgentTools = {
      async scheduleReattempt() { return {} as WriteResult; },
      async validatePincode(p) {
        const r = await pincodeSvc.validate(p);
        return { pincode: r.proposedPincode, valid: r.valid, serviceable: r.serviceable };
      },
      async validatePincodeDetailed(p, orig) {
        return pincodeSvc.validate(p, orig);
      },
      async updateAddress(a) {
        const key = `k_addr_${a.awb}_${a.pincode}`;
        tmsWrites.push({ awb: a.awb, action: "address_update", status: "verified", idempotency_key: key });
        return {
          idempotencyKey: key,
          attempts: 1,
          verifiedViaReadback: false,
          deduplicated: false,
          snapshot: {
            awb: a.awb,
            status: "NDR",
            next_attempt: null,
            address: { line1: a.line1, landmark: a.landmark, city: a.city, pincode: a.pincode },
            payment_mode: "COD",
            payment_link: null,
            opted_out: false,
          },
        };
      },
      async convertToPrepaid() {
        tmsWrites.push({ awb: "DLVINT_B", action: "prepaid", status: "verified", idempotency_key: "k_bad" });
        return {} as WriteResult;
      },
      async confirmRTO() { return {} as WriteResult; },
      async optOutCustomer(a) {
        tmsWrites.push({ awb: a.awb, action: "opt_out", status: "verified", idempotency_key: `k_opt_${a.awb}` });
        return {
          idempotencyKey: `k_opt_${a.awb}`,
          attempts: 1,
          verifiedViaReadback: false,
          deduplicated: false,
          snapshot: {
            awb: a.awb,
            status: "NDR",
            next_attempt: null,
            address: { line1: "10", city: "Chennai", pincode: "600001" },
            payment_mode: "COD",
            payment_link: null,
            opted_out: true,
          },
        };
      },
    };

    const scriptedIntents = [
      // Brand B: prepaid ask -> blocked by Brand B policy
      { detected_language: "ta" as const, intent: "request_prepaid" as const, slots: {}, confidence: 0.95, reasoning_summary: "" },
      // Brand B: invalid 5-digit pin
      { detected_language: "ta" as const, intent: "provide_address" as const, slots: { line1: "Flat 12, Anna Nagar", landmark: "SBI ATM", pincode: "60002" }, confidence: 0.95, reasoning_summary: "" },
      // Brand B: timeout pin (unavailable)
      { detected_language: "ta" as const, intent: "provide_address" as const, slots: { pincode: "600099" }, confidence: 0.95, reasoning_summary: "" },
      // Brand B: valid serviceable pin
      { detected_language: "ta" as const, intent: "provide_address" as const, slots: { pincode: "600020" }, confidence: 0.95, reasoning_summary: "" },
      // Confirm in Tamil script
      { detected_language: "ta" as const, intent: "confirm" as const, slots: {}, confidence: 0.99, reasoning_summary: "" },
    ];
    let idx = 0;

    const orch = new NdrConversationOrchestrator({
      store,
      tools,
      nowFn: () => NOW,
      brandConfigProvider: async (name) => resolveEffectiveBrandPolicy(name, BRANDS),
      llm: {
        async understand() {
          const nlu = scriptedIntents[Math.min(idx++, scriptedIntents.length - 1)]!;
          return { nlu, usage: { promptTokens: 400, outputTokens: 80 }, latencyMs: 25, model: "int-test" };
        },
      },
    });

    // --- Journey 1: Brand B Tamil customer ---
    const shipB: ShipmentContext = {
      awb: "DLVINT_B",
      ndrId: "NDRINT_B",
      brand: "Brand B",
      reasonCode: "ADDRESS_ISSUE",
      courierRemark: "Pincode mismatch",
      codAmount: 1200,
      customerName: "Meena Iyer",
      customerPhone: "9840011223",
      preferredLanguage: "ta",
      address: { line1: "10, Secret Street", city: "Chennai", pincode: "600001" },
      items: [{ sku: "SKU1", name: "Lipstick", qty: 1 }],
      optedOut: false,
    };

    const startB = await orch.startConversation({ shipment: shipB, channel: "eval" });
    assert.ok(hasExpectedOutputScript(startB.messages[0]!.text, "ta"));
    assert.ok(startB.messages[0]!.text.includes("Brand B Luxe"));
    assert.ok(startB.messages[0]!.text.includes("DLVINT_B"));

    const rPrepaid = await orch.handleCustomerMessage(startB.conversationId, "ஆன்லைன் கட்டண இணைப்பு அனுப்பலாமா?");
    assert.ok(hasExpectedOutputScript(rPrepaid.messages[0]!.text, "ta"));
    assert.ok(rPrepaid.messages[0]!.text.includes("Brand B Concierge"));
    assert.equal(tmsWrites.length, 0);

    const rShort = await orch.handleCustomerMessage(startB.conversationId, "Flat 12, Anna Nagar, SBI ATM, 60002");
    assert.ok(hasExpectedOutputScript(rShort.messages[0]!.text, "ta"));
    assert.equal(rShort.state, "COLLECTING_DETAILS");

    const rTimeout = await orch.handleCustomerMessage(startB.conversationId, "600099");
    assert.ok(hasExpectedOutputScript(rTimeout.messages[0]!.text, "ta"));
    assert.equal(rTimeout.state, "COLLECTING_DETAILS");
    assert.equal(tmsWrites.length, 0);

    const rValid = await orch.handleCustomerMessage(startB.conversationId, "600020");
    assert.equal(rValid.state, "AWAITING_CONFIRMATION");
    assert.ok(hasExpectedOutputScript(rValid.messages[0]!.text, "ta"));

    const rDone = await orch.handleCustomerMessage(startB.conversationId, "ஆம், சரி");
    assert.equal(rDone.state, "RESOLVED");
    assert.equal(tmsWrites.length, 1);

    // Voice disabled for Brand B
    assert.equal(
      checkVoiceCallEligibility({
        optedOut: false,
        phoneOptedOutGlobal: false,
        reminderCount: 1,
        conversationState: "REMINDER_SENT",
        conversationOutcome: null,
        shipmentTmsStatus: "NDR",
        hasExistingCall: false,
        brandVoiceEnabled: BRAND_B.voiceFallbackEnabled,
        now: NOW,
      }).reason,
      "BRAND_VOICE_DISABLED"
    );

    // --- Journey 2: Brand A Hindi Devanagari + template '699' preserved + STOP overrides brand ---
    const shipA: ShipmentContext = {
      awb: "DLVINT_A",
      ndrId: "NDRINT_A",
      brand: "Brand A",
      reasonCode: "CUSTOMER_NOT_REACHABLE",
      courierRemark: "Switched off",
      codAmount: 1499,
      customerName: "Rohit",
      customerPhone: "9811199988",
      preferredLanguage: "hi",
      address: { line1: "22, Secret Lane", city: "Delhi", pincode: "110016" },
      items: [{ sku: "SKU2", name: "Kurta", qty: 1 }],
      optedOut: false,
    };

    const startA = await orch.startConversation({ shipment: shipA, channel: "eval" });
    assert.ok(
      startA.messages[0]!.text.includes("699 orders"),
      "Template literal '699' must NOT be corrupted by codAmount replacement!"
    );
    assert.ok(startA.messages[0]!.text.includes("DLVINT_A"), "Actual AWB must render cleanly");

    const stopA = await orch.handleCustomerMessage(startA.conversationId, "मैसेज मत भेजो");
    assert.equal(stopA.state, "OPTED_OUT");
    assert.ok(hasExpectedOutputScript(stopA.messages[0]!.text, "hi"));

    // Voice blocked after STOP even though Brand A has voice_fallback_enabled = true
    assert.equal(
      checkVoiceCallEligibility({
        optedOut: true,
        phoneOptedOutGlobal: true,
        reminderCount: 1,
        conversationState: "OPTED_OUT",
        conversationOutcome: "opt_out",
        shipmentTmsStatus: "NDR",
        hasExistingCall: false,
        brandVoiceEnabled: BRAND_A.voiceFallbackEnabled,
        now: NOW,
      }).reason,
      "OPTED_OUT"
    );

    // --- Analytics & PII-safe CSV cross-check ---
    const convB = (await store.getConversation(startB.conversationId))!;
    const convA = (await store.getConversation(startA.conversationId))!;

    const analytics = computeAdvancedAnalytics({
      shipments: [
        {
          awb: shipB.awb, ndr_id: shipB.ndrId, brand_name: shipB.brand,
          reason_code: shipB.reasonCode, attempted_at: "2026-12-22T06:00:00Z",
          tms_status: "NDR", ndr_status: "open", opted_out: false,
          preferred_language: "ta", address_city: "Chennai", address_pincode: "600020",
          customer_phone_masked: "98******23",
        },
        {
          awb: shipA.awb, ndr_id: shipA.ndrId, brand_name: shipA.brand,
          reason_code: shipA.reasonCode, attempted_at: "2026-12-22T06:05:00Z",
          tms_status: "NDR", ndr_status: "open", opted_out: true,
          preferred_language: "hi", address_city: "Delhi", address_pincode: "110016",
          customer_phone_masked: "98******88",
        },
      ],
      conversations: [
        {
          id: convB.id, awb: convB.awb, language: convB.language, state: convB.state,
          control_mode: convB.controlMode, outcome: convB.outcome, reminder_count: 0,
          first_outbound_at: convB.firstOutboundAt, last_message_at: convB.lastMessageAt,
          resolved_at: convB.resolvedAt, total_prompt_tokens: convB.totalPromptTokens,
          total_output_tokens: convB.totalOutputTokens, estimated_cost_inr: convB.estimatedCostInr,
        },
        {
          id: convA.id, awb: convA.awb, language: convA.language, state: convA.state,
          control_mode: convA.controlMode, outcome: convA.outcome, reminder_count: 0,
          first_outbound_at: convA.firstOutboundAt, last_message_at: convA.lastMessageAt,
          resolved_at: convA.resolvedAt, total_prompt_tokens: convA.totalPromptTokens,
          total_output_tokens: convA.totalOutputTokens, estimated_cost_inr: convA.estimatedCostInr,
        },
      ],
      writebacks: tmsWrites,
      filters: { estimatedRtoCostInr: 175, estimatedVoiceCallCostInr: 2.5 },
    });

    // Only Brand B's verified address_update counts as rescued (NOT Brand A's opt_out!)
    assert.equal(analytics.kpis.totalNdrShipments, 2);
    assert.equal(analytics.kpis.rescuedShipments, 1);
    assert.equal(analytics.financials.estimatedRtoCostAvoidedInr, 175);

    const csv = generateAnalyticsCsv(analytics, "outcomes");
    assert.ok(!csv.includes("9840011223"), "Raw Brand B phone must NOT appear in CSV");
    assert.ok(!csv.includes("9811199988"), "Raw Brand A phone must NOT appear in CSV");
    assert.ok(!csv.includes("Secret Street"), "Raw street address must NOT appear in CSV");
    assert.ok(!csv.includes("Secret Lane"), "Raw street address must NOT appear in CSV");
  });
});
