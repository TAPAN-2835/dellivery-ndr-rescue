import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  InMemoryConversationStore,
  NdrConversationOrchestrator,
  type AgentTools,
  type ShipmentContext,
} from "../src/lib/agent";
import { buildMissingAddressMessage } from "../src/lib/agent/messages";
import { containsForbiddenPromise } from "../src/lib/safety";
import { TmsRateLimiter, type WriteResult } from "../src/lib/tms";

const NOW = new Date("2026-12-22T06:30:00.000Z");

function makeShip(overrides: Partial<ShipmentContext> = {}): ShipmentContext {
  return {
    awb: "DLVQA001",
    ndrId: "NDRQA001",
    brand: "Snitch",
    reasonCode: "CUSTOMER_NOT_REACHABLE",
    courierRemark: "No answer",
    codAmount: 899,
    customerName: "QA User",
    customerPhone: "9812345678",
    preferredLanguage: "hinglish",
    address: { line1: "14, Civil Lines", city: "Lucknow", pincode: "226010" },
    items: [{ sku: "SKU7", name: "Kurta", qty: 1 }],
    optedOut: false,
    ...overrides,
  };
}

function makeTools(calls: string[]): AgentTools {
  const snap = (awb: string, patch: Record<string, unknown> = {}): WriteResult => ({
    idempotencyKey: `qa_${awb}`,
    attempts: 1,
    verifiedViaReadback: false,
    deduplicated: false,
    snapshot: {
      awb,
      status: "REATTEMPT_SCHEDULED",
      next_attempt: { date: "2026-12-23", slot: "morning" },
      address: { line1: "14, Civil Lines", city: "Lucknow", pincode: "226010" },
      payment_mode: "COD",
      payment_link: null,
      opted_out: false,
      ...patch,
    },
  });
  return {
    async scheduleReattempt(a) {
      await new Promise((r) => setTimeout(r, 25));
      calls.push(`reattempt:${a.date}:${a.slot}`);
      return snap(a.awb, { next_attempt: { date: a.date, slot: a.slot } });
    },
    async validatePincode(p) {
      return {
        pincode: p,
        valid: /^\d{6}$/.test(p),
        serviceable: /^\d{6}$/.test(p),
      };
    },
    async updateAddress(a) {
      calls.push(`address:${a.pincode}`);
      return snap(a.awb, { status: "NDR" });
    },
    async convertToPrepaid(a) {
      calls.push("prepaid");
      return snap(a.awb, { status: "NDR", payment_mode: "PREPAID_PENDING" });
    },
    async confirmRTO(a) {
      calls.push("rto");
      return snap(a.awb, { status: "RTO_CONFIRMED" });
    },
    async optOutCustomer(a) {
      calls.push("optout");
      return snap(a.awb, { opted_out: true });
    },
  };
}

describe("Phase 9 QA Audit Regressions", () => {
  it("serializes simultaneous duplicate confirmations so only ONE TMS write runs", async () => {
    const calls: string[] = [];
    const store = new InMemoryConversationStore();
    let nluCount = 0;
    const orch = new NdrConversationOrchestrator({
      store,
      tools: makeTools(calls),
      nowFn: () => NOW,
      llm: {
        async understand() {
          nluCount += 1;
          return {
            nlu:
              nluCount === 1
                ? {
                    detected_language: "hinglish",
                    intent: "provide_slot",
                    slots: { day_offset: 1, slot: "morning" },
                    confidence: 0.95,
                    reasoning_summary: "",
                  }
                : {
                    detected_language: "hinglish",
                    intent: "confirm",
                    slots: {},
                    confidence: 0.99,
                    reasoning_summary: "",
                  },
            usage: { promptTokens: 100, outputTokens: 20 },
            latencyMs: 10,
            model: "qa",
          };
        },
      },
    });

    const start = await orch.startConversation({ shipment: makeShip() });
    await orch.handleCustomerMessage(start.conversationId, "kal subah bhej do");

    // Fire two identical confirmations simultaneously (comma variant!)
    const [r1, r2] = await Promise.all([
      orch.handleCustomerMessage(start.conversationId, "Haan, sahi hai"),
      orch.handleCustomerMessage(start.conversationId, "Haan, sahi hai"),
    ]);

    assert.equal(calls.length, 1, "Concurrent duplicate confirmations must produce only 1 TMS write");
    assert.equal(r1.state, "RESOLVED");
    assert.equal(r2.state, "COLLECTING_DETAILS");
  });

  it("queues multiple simultaneous TMS requests cleanly within the rate limit", async () => {
    let fakeNow = 0;
    const sleeps: number[] = [];
    const limiter = new TmsRateLimiter({
      maxRequestsPerMinute: 3,
      windowMs: 60_000,
      nowFn: () => fakeNow,
      sleepFn: async (ms) => {
        sleeps.push(ms);
        fakeNow += ms;
      },
    });

    await Promise.all(
      Array.from({ length: 6 }, async () => {
        await limiter.acquire("burstKey", "high");
      })
    );

    // First 3 acquire immediately; 4th triggers exactly one full 60s window roll;
    // 5th and 6th acquire immediately in the rolled window.
    assert.deepEqual(sleeps, [60_000]);
  });

  it("blocks newly caught forbidden promise phrasings without blocking polite refusals", () => {
    assert.equal(containsForbiddenPromise("We will refund your money shortly.").violated, true);
    assert.equal(containsForbiddenPromise("Free delivery is guaranteed on this order.").violated, true);
    assert.equal(containsForbiddenPromise("Your discount is confirmed!").violated, true);
    assert.equal(containsForbiddenPromise("Sorry, I can't promise any discounts, refunds, or extra offers.").violated, false);
  });

  it("localizes missing-address follow-up field names for HI, Hinglish, and TA", () => {
    const hi = buildMissingAddressMessage("hi", ["house/flat number and street", "nearby landmark", "6-digit pincode"]);
    const ta = buildMissingAddressMessage("ta", ["house/flat number and street", "nearby landmark", "6-digit pincode"]);
    const hg = buildMissingAddressMessage("hinglish", ["house/flat number and street", "nearby landmark", "6-digit pincode"]);
    assert.ok(!hi.includes("house/flat"));
    assert.ok(!ta.includes("house/flat"));
    assert.ok(!hg.includes("house/flat"));
    assert.ok(/[\u0900-\u097f]/.test(hi));
    assert.ok(/[\u0b80-\u0bff]/.test(ta));
  });

  it("collects incomplete address over multiple turns before calling updateAddress", async () => {
    const calls: string[] = [];
    const store = new InMemoryConversationStore();
    let step = 0;
    const orch = new NdrConversationOrchestrator({
      store,
      tools: makeTools(calls),
      nowFn: () => NOW,
      llm: {
        async understand() {
          step += 1;
          const seq = [
            { line1: "House 14, Sector 9" },
            { landmark: "Hanuman temple", pincode: "226010" },
          ];
          return {
            nlu:
              step <= 2
                ? {
                    detected_language: "hinglish" as const,
                    intent: "provide_address" as const,
                    slots: seq[step - 1]!,
                    confidence: 0.95,
                    reasoning_summary: "",
                  }
                : {
                    detected_language: "hinglish" as const,
                    intent: "confirm" as const,
                    slots: {},
                    confidence: 0.99,
                    reasoning_summary: "",
                  },
            usage: { promptTokens: 100, outputTokens: 20 },
            latencyMs: 10,
            model: "qa",
          };
        },
      },
    });

    const start = await orch.startConversation({
      shipment: makeShip({ reasonCode: "ADDRESS_ISSUE" }),
    });
    const t1 = await orch.handleCustomerMessage(start.conversationId, "House 14, Sector 9");
    assert.equal(t1.state, "COLLECTING_DETAILS");
    assert.equal(calls.length, 0);

    const t2 = await orch.handleCustomerMessage(start.conversationId, "Hanuman temple, 226010");
    assert.equal(t2.state, "AWAITING_CONFIRMATION");
    assert.equal(calls.length, 0);

    const t3 = await orch.handleCustomerMessage(start.conversationId, "Haan, theek hai");
    assert.equal(t3.state, "RESOLVED");
    assert.deepEqual(calls, ["address:226010"]);
  });

  it("handles 'never ordered' refusal cleanly with RTO confirmation", async () => {
    const calls: string[] = [];
    const store = new InMemoryConversationStore();
    let step = 0;
    const orch = new NdrConversationOrchestrator({
      store,
      tools: makeTools(calls),
      nowFn: () => NOW,
      llm: {
        async understand() {
          step += 1;
          return {
            nlu:
              step === 1
                ? {
                    detected_language: "en",
                    intent: "request_rto",
                    slots: { rto_reason: "Customer never ordered" },
                    confidence: 0.97,
                    reasoning_summary: "",
                  }
                : {
                    detected_language: "en",
                    intent: "confirm",
                    slots: {},
                    confidence: 0.99,
                    reasoning_summary: "",
                  },
            usage: { promptTokens: 100, outputTokens: 20 },
            latencyMs: 10,
            model: "qa",
          };
        },
      },
    });

    const start = await orch.startConversation({
      shipment: makeShip({ reasonCode: "CUSTOMER_REFUSED", preferredLanguage: "en" }),
    });
    const t1 = await orch.handleCustomerMessage(start.conversationId, "I never ordered this. Cancel it.");
    assert.equal(t1.state, "AWAITING_CONFIRMATION");
    assert.equal(calls.length, 0);

    const t2 = await orch.handleCustomerMessage(start.conversationId, "Yes, correct");
    assert.equal(t2.state, "RESOLVED");
    assert.equal(t2.outcome, "rto");
    assert.deepEqual(calls, ["rto"]);
  });
});
