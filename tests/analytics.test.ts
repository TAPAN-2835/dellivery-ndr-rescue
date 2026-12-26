import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeAdvancedAnalytics,
  DEFAULT_ESTIMATED_RTO_COST_INR,
  generateAnalyticsCsv,
} from "../src/lib/analytics/engine";

describe("Bonus 5: Advanced NDR Analytics & Rescue-Cost Reporting", () => {
  it("handles empty datasets cleanly with null rates and zero financial estimates", () => {
    const summary = computeAdvancedAnalytics({
      shipments: [],
      conversations: [],
      writebacks: [],
    });
    assert.equal(summary.kpis.totalNdrShipments, 0);
    assert.equal(summary.kpis.rescuePercent, null);
    assert.equal(summary.kpis.medianResolutionMinutes, null);
    assert.equal(summary.financials.costPerRescuedInr, null);
    assert.equal(summary.financials.estimatedRtoCostAvoidedInr, 0);
    assert.equal(summary.filters.estimatedRtoCostInr, DEFAULT_ESTIMATED_RTO_COST_INR);
  });

  it("excludes unverified write-backs from rescues and deduplicates duplicate events", () => {
    const summary = computeAdvancedAnalytics({
      shipments: [
        { awb: "A1", ndr_id: "N1", brand_name: "Wakefit", reason_code: "CUSTOMER_NOT_REACHABLE", attempted_at: "2026-12-20T10:00:00Z", tms_status: "REATTEMPT_SCHEDULED", ndr_status: "open", opted_out: false, preferred_language: "en", address_city: "Bengaluru", address_pincode: "560038", customer_phone_masked: "98******10" },
        { awb: "A2", ndr_id: "N2", brand_name: "Plum", reason_code: "ADDRESS_ISSUE", attempted_at: "2026-12-21T10:00:00Z", tms_status: "NDR", ndr_status: "open", opted_out: false, preferred_language: "hi", address_city: "Delhi", address_pincode: "110016", customer_phone_masked: "97******11" },
        { awb: "A3", ndr_id: "N3", brand_name: "Plum", reason_code: "CUSTOMER_REFUSED", attempted_at: "2026-12-22T10:00:00Z", tms_status: "RTO_CONFIRMED", ndr_status: "closed", opted_out: false, preferred_language: "ta", address_city: "Chennai", address_pincode: "600020", customer_phone_masked: "96******12" },
      ],
      conversations: [
        { id: "c1", awb: "A1", language: "en", state: "RESOLVED", control_mode: "ai", outcome: "reattempt", reminder_count: 0, first_outbound_at: "2026-12-20T10:05:00Z", last_message_at: "2026-12-20T10:15:00Z", resolved_at: "2026-12-20T10:25:00Z", total_prompt_tokens: 1000, total_output_tokens: 200, estimated_cost_inr: 0.1 },
        { id: "c2", awb: "A2", language: "hi", state: "ESCALATED_OPS", control_mode: "human", outcome: "address_update", reminder_count: 1, first_outbound_at: "2026-12-21T10:05:00Z", last_message_at: "2026-12-21T10:35:00Z", resolved_at: null, total_prompt_tokens: 800, total_output_tokens: 100, estimated_cost_inr: 0.08 },
        { id: "c3", awb: "A3", language: "ta", state: "RESOLVED", control_mode: "ai", outcome: "rto", reminder_count: 0, first_outbound_at: "2026-12-22T10:05:00Z", last_message_at: "2026-12-22T10:20:00Z", resolved_at: "2026-12-22T10:45:00Z", total_prompt_tokens: 500, total_output_tokens: 50, estimated_cost_inr: 0.05 },
      ],
      writebacks: [
        // Duplicate verified key for A1 -> must count as ONE rescue
        { awb: "A1", action: "reattempt", status: "verified", idempotency_key: "k1" },
        { awb: "A1", action: "reattempt", status: "verified", idempotency_key: "k1" },
        // Unverified pending write-back for A2 -> MUST NOT count as rescued!
        { awb: "A2", action: "address_update", status: "pending", idempotency_key: "k2" },
        // Verified RTO for A3 -> NOT a rescue
        { awb: "A3", action: "rto", status: "verified", idempotency_key: "k3" },
      ],
      filters: { estimatedRtoCostInr: 180, estimatedVoiceCallCostInr: 2 },
    });

    assert.equal(summary.kpis.totalNdrShipments, 3);
    assert.equal(summary.kpis.rescuedShipments, 1, "Only A1 has a verified rescue write-back");
    assert.equal(summary.kpis.confirmedRtoShipments, 1);
    assert.equal(summary.kpis.unresolvedShipments, 1);
    assert.equal(summary.kpis.rescuePercent, 33.3);
    assert.equal(summary.kpis.firstContactResolutionPercent, 33.3);
    assert.equal(summary.kpis.avgResolutionMinutes, 30); // (20 + 40) / 2
    assert.equal(summary.kpis.medianResolutionMinutes, 30);
    assert.equal(summary.financials.estimatedRtoCostAvoidedInr, 180);
    assert.equal(summary.financials.estimatedAiCostInr, 0.23);
    assert.equal(summary.financials.isEstimate, true);
    assert.equal(summary.byBrand.length, 2);
  });

  it("supports date-range and brand filters and exports PII-safe CSV reports", () => {
    const summary = computeAdvancedAnalytics({
      shipments: [
        { awb: "A1", ndr_id: "N1", brand_name: "boAt", reason_code: "CUSTOMER_NOT_REACHABLE", attempted_at: "2026-12-20T10:00:00Z", tms_status: "NDR", ndr_status: "open", opted_out: false, preferred_language: "en", address_city: "Delhi", address_pincode: "110016", customer_phone_masked: "98******10" },
        { awb: "A2", ndr_id: "N2", brand_name: "Snitch", reason_code: "COD_NOT_READY", attempted_at: "2026-12-22T10:00:00Z", tms_status: "NDR", ndr_status: "open", opted_out: false, preferred_language: "hinglish", address_city: "Mumbai", address_pincode: "400021", customer_phone_masked: "99******22" },
      ],
      conversations: [],
      writebacks: [],
      filters: { dateFrom: "2026-12-21", brand: "Snitch" },
    });

    assert.equal(summary.kpis.totalNdrShipments, 1);
    assert.equal(summary.kpis.rescuedShipments, 0);
    assert.equal(summary.financials.costPerRescuedInr, null);

    const outcomesCsv = generateAnalyticsCsv(summary, "outcomes");
    const brandsCsv = generateAnalyticsCsv(summary, "brands");
    const costsCsv = generateAnalyticsCsv(summary, "costs");
    const recoveryCsv = generateAnalyticsCsv(summary, "recovery");

    assert.ok(outcomesCsv.includes("A2") && !outcomesCsv.includes("A1"));
    assert.ok(outcomesCsv.includes("99******22"));
    assert.ok(brandsCsv.includes("Snitch"));
    assert.ok(costsCsv.includes("estimated_rto_cost_avoided_inr"));
    assert.ok(recoveryCsv.includes("rescue_percent"));
  });
});
