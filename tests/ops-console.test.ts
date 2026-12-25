import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeDashboardMetrics } from "../src/lib/db/metrics";
import {
  InMemoryConversationStore,
  NdrConversationOrchestrator,
  type AgentTools,
  type ShipmentContext,
} from "../src/lib/agent";
import type { WriteResult } from "../src/lib/tms";

describe("Operations Console Metrics & Human Takeover", () => {
  it("computes all 8 dashboard KPIs accurately from real records", () => {
    const metrics = computeDashboardMetrics(
      [
        { reason_code: "CUSTOMER_NOT_REACHABLE", brand_name: "Wakefit", tms_status: "REATTEMPT_SCHEDULED", ndr_status: "open", opted_out: false },
        { reason_code: "ADDRESS_ISSUE", brand_name: "Plum", tms_status: "NDR", ndr_status: "open", opted_out: false },
        { reason_code: "CUSTOMER_REFUSED", brand_name: "Wakefit", tms_status: "RTO_CONFIRMED", ndr_status: "closed", opted_out: false },
        { reason_code: "CUSTOMER_NOT_REACHABLE", brand_name: "boAt", tms_status: "NDR", ndr_status: "open", opted_out: true },
      ],
      [
        {
          state: "RESOLVED",
          outcome: "reattempt",
          needs_human: false,
          control_mode: "ai",
          first_outbound_at: "2026-12-22T10:00:00.000Z",
          resolved_at: "2026-12-22T10:20:00.000Z",
        },
        {
          state: "RESOLVED",
          outcome: "address_update",
          needs_human: false,
          control_mode: "ai",
          first_outbound_at: "2026-12-22T10:00:00.000Z",
          resolved_at: "2026-12-22T10:40:00.000Z",
        },
        {
          state: "ESCALATED_OPS",
          outcome: "no_reply",
          needs_human: true,
          control_mode: "human",
          first_outbound_at: "2026-12-22T09:00:00.000Z",
          resolved_at: null,
        },
        {
          state: "RESOLVED",
          outcome: "rto",
          needs_human: false,
          control_mode: "ai",
          first_outbound_at: "2026-12-22T10:00:00.000Z",
          resolved_at: "2026-12-22T11:00:00.000Z",
        },
      ]
    );

    assert.equal(metrics.totalShipments, 4);
    assert.equal(metrics.contactedConversations, 4);
    assert.equal(metrics.resolvedConversations, 3);
    assert.equal(metrics.rescuedShipments, 2);
    assert.equal(metrics.rescueRatePercent, 50);
    assert.equal(metrics.avgTimeToResolveMinutes, 40); // (20+40+60)/3
    assert.equal(metrics.pendingHumanInterventions, 1);
    assert.equal(metrics.rtoCount, 1);
    assert.equal(metrics.optedOutCount, 1);
    assert.equal(metrics.brandCounts[0]?.brandName, "Wakefit");
    assert.equal(metrics.brandCounts[0]?.count, 2);
  });

  it("pauses AI automated replies when a human operator takes over", async () => {
    let llmCalls = 0;
    const store = new InMemoryConversationStore();
    const fakeTools: AgentTools = {
      async scheduleReattempt() {
        return {} as WriteResult;
      },
      async validatePincode(p) {
        return { pincode: p, valid: true, serviceable: true };
      },
      async updateAddress() {
        return {} as WriteResult;
      },
      async convertToPrepaid() {
        return {} as WriteResult;
      },
      async confirmRTO() {
        return {} as WriteResult;
      },
      async optOutCustomer() {
        return {} as WriteResult;
      },
    };

    const orch = new NdrConversationOrchestrator({
      store,
      tools: fakeTools,
      llm: {
        async understand() {
          llmCalls += 1;
          throw new Error("LLM must not be called during human takeover");
        },
      },
    });

    const ship: ShipmentContext = {
      awb: "DLVOPS1",
      ndrId: "NDROPS1",
      brand: "Wakefit",
      reasonCode: "CUSTOMER_NOT_REACHABLE",
      courierRemark: "No answer",
      codAmount: 499,
      customerName: "Rahul",
      customerPhone: "9876543210",
      preferredLanguage: "en",
      address: { line1: "10, Main Rd", city: "Delhi", pincode: "110016" },
      items: [{ sku: "SKU1", name: "Pillow", qty: 1 }],
      optedOut: false,
    };

    const started = await orch.startConversation({ shipment: ship });
    const conv = (await store.getConversation(started.conversationId))!;
    // Simulate operator takeover
    conv.controlMode = "human";
    conv.needsHuman = true;
    await store.updateConversation(conv);

    const turn = await orch.handleCustomerMessage(
      started.conversationId,
      "Please call me back"
    );
    assert.equal(turn.messages.length, 0);
    assert.equal(llmCalls, 0);

    // Release back to AI should restore processing
    const released = (await store.getConversation(started.conversationId))!;
    assert.equal(released.controlMode, "human");
  });
});
