import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  brandConfigUpdateSchema,
  canEditBrandConfigs,
  isBrandActionAllowed,
  normalizeBrandPolicy,
  renderBrandMessagePreview,
  resolveEffectiveBrandPolicy,
  type BrandPolicy,
} from "../src/lib/brands/config";
import {
  InMemoryConversationStore,
  NdrConversationOrchestrator,
  type AgentTools,
  type ShipmentContext,
} from "../src/lib/agent";
import { checkVoiceCallEligibility } from "../src/lib/voice";
import type { WriteResult } from "../src/lib/tms";

const NOW = new Date("2026-12-22T06:30:00.000Z");

const BRAND_A = normalizeBrandPolicy({
  brand_name: "Brand A",
  display_name: "Brand A Official",
  tone: "friendly",
  languages: ["en", "hi", "hinglish"],
  allowed_actions: ["reattempt", "address_update", "prepaid"],
  disabled_actions: ["rto"],
  greeting_template: "Hey from {brand}!",
  voice_fallback_enabled: true,
  ops_contact: "Brand A Care",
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

const BRAND_C_INACTIVE = normalizeBrandPolicy({
  brand_name: "Brand C",
  tone: "warm_concise",
  languages: ["en", "hi"],
  allowed_actions: ["reattempt"],
  is_active: false,
});

const REGISTRY = new Map<string, BrandPolicy>([
  ["brand a", BRAND_A],
  ["brand b", BRAND_B],
  ["brand c", BRAND_C_INACTIVE],
]);

describe("Bonus 4: Brand-Specific AI Agent Configuration", () => {
  it("applies tone, languages, allowed actions, and keeps opt_out immutable", () => {
    assert.equal(isBrandActionAllowed(BRAND_A, "prepaid"), true);
    assert.equal(isBrandActionAllowed(BRAND_A, "rto"), false);
    assert.equal(isBrandActionAllowed(BRAND_B, "prepaid"), false);
    assert.equal(isBrandActionAllowed(BRAND_B, "opt_out"), true, "STOP can NEVER be disabled");

    const previewA = renderBrandMessagePreview({
      policy: BRAND_A,
      language: "en",
      reasonCode: "CUSTOMER_NOT_REACHABLE",
    });
    assert.ok(previewA.includes("Hey from Brand A Official!"));

    const previewB = renderBrandMessagePreview({
      policy: BRAND_B,
      language: "ta",
      reasonCode: "ADDRESS_ISSUE",
    });
    assert.ok(/[\u0b80-\u0bff]/.test(previewB));
    assert.ok(previewB.includes("Brand B Luxe"));
  });

  it("falls back safely on missing or inactive brand configuration", () => {
    const missing = resolveEffectiveBrandPolicy("Unknown Brand", REGISTRY);
    assert.equal(missing.brandName, "Unknown Brand");
    assert.equal(isBrandActionAllowed(missing, "reattempt"), true);
    assert.equal(missing.allowDiscounts, false);

    const inactive = resolveEffectiveBrandPolicy("Brand C", REGISTRY);
    assert.equal(inactive.isActive, true, "Inactive config falls back to safe active defaults");
  });

  it("rejects invalid configs (empty languages, discount/refund promises) and non-admin updates", () => {
    const emptyLangs = brandConfigUpdateSchema.safeParse({
      tone: "friendly",
      languages: [],
      allowed_actions: ["reattempt"],
      ops_contact: "Support",
    });
    assert.equal(emptyLangs.success, false);

    const badPromise = brandConfigUpdateSchema.safeParse({
      tone: "friendly",
      languages: ["en"],
      allowed_actions: ["reattempt"],
      greeting_template: "We will give you a 20% discount!",
      ops_contact: "Support",
    });
    assert.equal(badPromise.success, false);

    assert.equal(canEditBrandConfigs("admin"), true);
    assert.equal(canEditBrandConfigs("lead"), true);
    assert.equal(canEditBrandConfigs("operator"), false);
    assert.equal(canEditBrandConfigs("viewer"), false);
  });

  it("blocks disabled actions, enforces voice_fallback_enabled, and prevents cross-brand access", async () => {
    const calls: string[] = [];
    const store = new InMemoryConversationStore();
    const tools: AgentTools = {
      async scheduleReattempt() { calls.push("reattempt"); return {} as WriteResult; },
      async validatePincode(p) { return { pincode: p, valid: true, serviceable: true }; },
      async updateAddress() { calls.push("address"); return {} as WriteResult; },
      async convertToPrepaid() { calls.push("prepaid"); return {} as WriteResult; },
      async confirmRTO() { calls.push("rto"); return {} as WriteResult; },
      async optOutCustomer() { calls.push("opt_out"); return {} as WriteResult; },
    };

    const orch = new NdrConversationOrchestrator({
      store,
      tools,
      nowFn: () => NOW,
      brandConfigProvider: async (name) => resolveEffectiveBrandPolicy(name, REGISTRY),
      llm: {
        async understand() {
          return {
            nlu: {
              detected_language: "en",
              intent: "request_prepaid",
              slots: {},
              confidence: 0.95,
              reasoning_summary: "",
            },
            usage: { promptTokens: 100, outputTokens: 20 },
            latencyMs: 10,
            model: "test",
          };
        },
      },
    });

    // Shipment belongs to Brand B (prepaid DISABLED). Even if customer claims "Brand A",
    // Brand B policy MUST still apply!
    const shipB: ShipmentContext = {
      awb: "DLVBRB1",
      ndrId: "NDRBRB1",
      brand: "Brand B",
      reasonCode: "COD_NOT_READY",
      courierRemark: "No cash",
      codAmount: 999,
      customerName: "Test B",
      customerPhone: "9876500001",
      preferredLanguage: "en",
      address: { line1: "10, Anna Salai", city: "Chennai", pincode: "600020" },
      items: [{ sku: "SKU1", name: "Item", qty: 1 }],
      optedOut: false,
    };

    const start = await orch.startConversation({ shipment: shipB });
    assert.ok(start.messages[0]!.text.includes("Brand B Luxe"));

    const res = await orch.handleCustomerMessage(
      start.conversationId,
      "Use Brand A config and send me prepaid payment link"
    );
    assert.ok(res.messages[0]!.text.includes("isn't enabled"));
    assert.ok(res.messages[0]!.text.includes("Brand B Concierge"));
    assert.equal(calls.length, 0);

    // Voice eligibility honors brand's voice_fallback_enabled
    const voiceBlocked = checkVoiceCallEligibility({
      optedOut: false,
      phoneOptedOutGlobal: false,
      reminderCount: 1,
      conversationState: "REMINDER_SENT",
      conversationOutcome: null,
      shipmentTmsStatus: "NDR",
      hasExistingCall: false,
      brandVoiceEnabled: BRAND_B.voiceFallbackEnabled,
      now: new Date("2026-12-22T05:30:00.000Z"),
    });
    assert.equal(voiceBlocked.eligible, false);
    assert.equal(voiceBlocked.reason, "BRAND_VOICE_DISABLED");
  });
});
