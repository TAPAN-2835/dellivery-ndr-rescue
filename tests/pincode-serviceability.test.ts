import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  PincodeServiceabilityService,
  TmsApiError,
  TmsTimeoutError,
  validateAddressCompleteness,
  type WriteResult,
} from "../src/lib/tms";
import {
  InMemoryConversationStore,
  NdrConversationOrchestrator,
  type AgentTools,
  type ShipmentContext,
} from "../src/lib/agent";

const NOW = new Date("2026-12-22T06:30:00.000Z");

describe("Bonus 2: Pincode Serviceability Validation", () => {
  it("validates serviceable pincodes, caches definitive results, and expires cache by TTL", async () => {
    let calls = 0;
    let fakeNow = 1_000_000;
    const svc = new PincodeServiceabilityService({
      ttlMs: 10_000,
      nowFn: () => fakeNow,
      checkFn: async (pin) => {
        calls += 1;
        return { pincode: pin, valid: true, serviceable: pin === "560038" };
      },
    });

    const r1 = await svc.validate("560038", "400013");
    assert.equal(r1.status, "serviceable");
    assert.equal(r1.cached, false);
    assert.equal(r1.originalPincode, "400013");
    assert.equal(r1.tmsHttpStatus, 200);
    assert.equal(calls, 1);

    // Within TTL -> cache hit
    fakeNow += 5_000;
    const r2 = await svc.validate("560038", "400013");
    assert.equal(r2.cached, true);
    assert.equal(r2.serviceable, true);
    assert.equal(calls, 1);

    // Past TTL -> fresh TMS call
    fakeNow += 10_000;
    const r3 = await svc.validate("560038", "400013");
    assert.equal(r3.cached, false);
    assert.equal(calls, 2);
  });

  it("rejects invalid length, non-numeric, leading-zero, and unserviceable pincodes", async () => {
    const svc = new PincodeServiceabilityService({
      checkFn: async (pin) => ({
        pincode: pin,
        valid: true,
        serviceable: pin !== "999999",
      }),
    });

    const shortPin = await svc.validate("41102");
    assert.equal(shortPin.status, "invalid_format");
    assert.equal(shortPin.reason, "INVALID_LENGTH");

    const alphaPin = await svc.validate("56A038");
    assert.equal(alphaPin.status, "invalid_format");
    assert.equal(alphaPin.reason, "NON_NUMERIC_PINCODE");

    const zeroPin = await svc.validate("012345");
    assert.equal(zeroPin.status, "invalid_format");

    const unserv = await svc.validate("999999");
    assert.equal(unserv.status, "unserviceable");
    assert.equal(unserv.serviceable, false);
    assert.equal(unserv.reason, "NOT_SERVICEABLE");
  });

  it("NEVER treats TMS timeout or outage as serviceable and does NOT cache unavailable status", async () => {
    let calls = 0;
    const svc = new PincodeServiceabilityService({
      ttlMs: 60_000,
      checkFn: async () => {
        calls += 1;
        if (calls === 1) {
          throw new TmsTimeoutError("/v1/pincodes/560038", 5000);
        }
        if (calls === 2) {
          throw new TmsApiError({
            code: "SERVER_ERROR",
            status: 503,
            message: "Down",
          });
        }
        return { pincode: "560038", valid: true, serviceable: true };
      },
    });

    const t1 = await svc.validate("560038");
    assert.equal(t1.status, "unavailable");
    assert.equal(t1.serviceable, false);
    assert.equal(t1.reason, "SERVICEABILITY_TIMEOUT");

    const t2 = await svc.validate("560038");
    assert.equal(t2.status, "unavailable");
    assert.equal(t2.serviceable, false);
    assert.equal(t2.tmsHttpStatus, 503);

    // Recovers cleanly on 3rd call (not poisoned by cached error!)
    const t3 = await svc.validate("560038");
    assert.equal(t3.status, "serviceable");
    assert.equal(t3.serviceable, true);
    assert.equal(calls, 3);
  });

  it("validates address completeness (missing house number & landmark)", () => {
    const noHouse = validateAddressCompleteness({
      line1: "MG Road",
      landmark: "Metro Station",
      pincode: "560038",
      pincodeVerified: true,
    });
    assert.equal(noHouse.complete, false);
    assert.ok(noHouse.missing.includes("house/flat number"));

    const noLandmark = validateAddressCompleteness({
      line1: "Flat 302, Shanti Apartments",
      landmark: "",
      pincode: "560038",
      pincodeVerified: true,
    });
    assert.equal(noLandmark.complete, false);
    assert.ok(noLandmark.missing.includes("nearby landmark"));

    const complete = validateAddressCompleteness({
      line1: "Flat 302, Shanti Apartments",
      landmark: "SBI ATM",
      pincode: "560038",
      pincodeVerified: true,
    });
    assert.equal(complete.complete, true);
  });

  it("blocks /address write-back on unavailable API, handles pincode changes, and logs PII-free metadata", async () => {
    const writes: string[] = [];
    const store = new InMemoryConversationStore();
    const ship: ShipmentContext = {
      awb: "DLVPIN1",
      ndrId: "NDRPIN1",
      brand: "Wakefit",
      reasonCode: "ADDRESS_ISSUE",
      courierRemark: "Pincode mismatch",
      codAmount: 499,
      customerName: "Pin Test",
      customerPhone: "9876543210",
      preferredLanguage: "en",
      address: { line1: "10, Old Rd", city: "Bengaluru", pincode: "560001" },
      items: [{ sku: "SKU1", name: "Pillow", qty: 1 }],
      optedOut: false,
    };

    const pincodeSvc = new PincodeServiceabilityService({
      ttlMs: 0,
      checkFn: async (pin) => {
        if (pin === "560099") throw new TmsTimeoutError(`/v1/pincodes/${pin}`, 3000);
        return { pincode: pin, valid: true, serviceable: pin === "560038" };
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
        writes.push(`address:${a.pincode}`);
        return {
          idempotencyKey: "k_pin",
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
      async convertToPrepaid() { return {} as WriteResult; },
      async confirmRTO() { return {} as WriteResult; },
      async optOutCustomer() { return {} as WriteResult; },
    };

    let step = 0;
    const orch = new NdrConversationOrchestrator({
      store,
      tools,
      nowFn: () => NOW,
      llm: {
        async understand() {
          step += 1;
          const seq = [
            { intent: "provide_address" as const, slots: { line1: "Flat 302, Green Apt", landmark: "SBI ATM", pincode: "560099" } },
            { intent: "provide_address" as const, slots: { pincode: "560038" } },
            { intent: "confirm" as const, slots: {} },
          ];
          const curr = seq[step - 1]!;
          return {
            nlu: { detected_language: "en", intent: curr.intent, slots: curr.slots, confidence: 0.95, reasoning_summary: "" },
            usage: { promptTokens: 100, outputTokens: 20 },
            latencyMs: 10,
            model: "test",
          };
        },
      },
    });

    const s = await orch.startConversation({ shipment: ship });

    // Turn 1: timeout on 560099 -> must NOT accept or write
    const t1 = await orch.handleCustomerMessage(s.conversationId, "Flat 302, Green Apt, SBI ATM, 560099");
    assert.equal(t1.state, "COLLECTING_DETAILS");
    assert.ok(t1.messages[0]!.text.toLowerCase().includes("temporary"));
    assert.equal(writes.length, 0);

    // Turn 2: customer changes pincode to 560038 -> serviceable -> confirm
    const t2 = await orch.handleCustomerMessage(s.conversationId, "Use 560038 instead");
    assert.equal(t2.state, "AWAITING_CONFIRMATION");
    assert.equal(writes.length, 0);

    // Turn 3: confirm -> single TMS address update
    const t3 = await orch.handleCustomerMessage(s.conversationId, "Yes, correct");
    assert.equal(t3.state, "RESOLVED");
    assert.deepEqual(writes, ["address:560038"]);

    // Verify PII-free audit event metadata
    const events = store.getEventsForAwb("DLVPIN1");
    const unavailableEv = events.find((e) => e.eventType === "PINCODE_VALIDATION_UNAVAILABLE");
    assert.ok(unavailableEv);
    assert.equal(unavailableEv.metadata?.original_pincode, "560001");
    assert.equal(unavailableEv.metadata?.proposed_pincode, "560099");
    assert.ok(!JSON.stringify(unavailableEv).includes("Flat 302"), "Street address must not leak into event metadata");
    assert.ok(!JSON.stringify(unavailableEv).includes("9876543210"), "Phone must not leak into event metadata");
  });
});
