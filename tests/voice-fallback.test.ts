import { describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  buildClosingTwiml,
  buildRecoveryTwiml,
  buildVoiceIdempotencyKey,
  checkVoiceCallEligibility,
  computeVoiceMetrics,
  mapDtmfOrSpeechToIntent,
  normalizeTwilioStatus,
  shouldRetryVoiceFailure,
  TwilioVoiceProvider,
  verifyTwilioSignature,
  VoiceProviderNotConfiguredError,
} from "../src/lib/voice";

// 2026-12-22 11:00 IST (05:30 UTC) — inside 09:00..20:00 IST
const VALID_IST_TIME = new Date("2026-12-22T05:30:00.000Z");
// 2026-12-22 22:00 IST (16:30 UTC) — outside calling hours
const LATE_IST_TIME = new Date("2026-12-22T16:30:00.000Z");

describe("Bonus 3: Outbound Voice Call Fallback", () => {
  it("enforces strict eligibility (STOP, resolved/RTO, reminder cap, duplicates, IST calling hours)", () => {
    const base = {
      optedOut: false,
      phoneOptedOutGlobal: false,
      reminderCount: 1,
      conversationState: "REMINDER_SENT",
      conversationOutcome: null,
      shipmentTmsStatus: "NDR",
      hasExistingCall: false,
      now: VALID_IST_TIME,
    };

    assert.equal(checkVoiceCallEligibility(base).eligible, true);
    assert.equal(
      checkVoiceCallEligibility({ ...base, optedOut: true }).reason,
      "OPTED_OUT"
    );
    assert.equal(
      checkVoiceCallEligibility({ ...base, phoneOptedOutGlobal: true }).reason,
      "OPTED_OUT"
    );
    assert.equal(
      checkVoiceCallEligibility({ ...base, shipmentTmsStatus: "RTO_CONFIRMED" }).reason,
      "ALREADY_RESOLVED_OR_RTO"
    );
    assert.equal(
      checkVoiceCallEligibility({ ...base, conversationState: "RESOLVED" }).reason,
      "ALREADY_RESOLVED_OR_RTO"
    );
    assert.equal(
      checkVoiceCallEligibility({ ...base, reminderCount: 0 }).reason,
      "REMINDER_NOT_YET_SENT"
    );
    assert.equal(
      checkVoiceCallEligibility({ ...base, hasExistingCall: true }).reason,
      "ALREADY_CALLED"
    );
    assert.equal(
      checkVoiceCallEligibility({ ...base, now: LATE_IST_TIME }).reason,
      "OUTSIDE_CALLING_HOURS_IST"
    );
  });

  it("generates stable idempotency keys and multilingual TwiML safely without raw PII", () => {
    const k1 = buildVoiceIdempotencyKey("conv-1", "DLV100");
    const k2 = buildVoiceIdempotencyKey("conv-1", "dlv100");
    assert.equal(k1, k2);

    const hiXml = buildRecoveryTwiml({
      language: "hi",
      gatherUrl: "https://example.com/api/voice/gather/job-1?a=1&b=2",
    });
    assert.ok(hiXml.includes('language="hi-IN"'));
    assert.ok(hiXml.includes("&amp;b=2"), "URL must be XML-escaped");
    assert.ok(hiXml.includes("1 दबाएं"));

    const taXml = buildRecoveryTwiml({
      language: "ta",
      gatherUrl: "https://example.com/api/voice/gather/job-1",
    });
    assert.ok(taXml.includes('language="ta-IN"'));
    assert.ok(taXml.includes("1-ஐ அழுத்தவும்"));

    const ambXml = buildClosingTwiml("en", "invalid_or_ambiguous");
    assert.ok(ambXml.includes("No changes were made"));
  });

  it("maps answered DTMF/speech responses safely and flags invalid responses", () => {
    assert.equal(mapDtmfOrSpeechToIntent({ digit: "1" }), "reattempt_interest");
    assert.equal(mapDtmfOrSpeechToIntent({ digit: "2" }), "prepaid_interest");
    assert.equal(mapDtmfOrSpeechToIntent({ digit: "3" }), "rto_request");
    assert.equal(mapDtmfOrSpeechToIntent({ digit: "9" }), "opt_out");
    assert.equal(mapDtmfOrSpeechToIntent({ digit: "5" }), "invalid_or_ambiguous");
    assert.equal(mapDtmfOrSpeechToIntent({ speech: "hmm maybe later" }), "invalid_or_ambiguous");
    assert.equal(mapDtmfOrSpeechToIntent({ speech: "STOP" }), "opt_out");
  });

  it("normalizes Twilio statuses and applies retry policy only to transient failed/busy", () => {
    assert.equal(normalizeTwilioStatus("no-answer"), "no_answer");
    assert.equal(normalizeTwilioStatus("in-progress"), "answered");
    assert.equal(normalizeTwilioStatus("busy"), "busy");
    assert.equal(normalizeTwilioStatus("failed"), "failed");
    assert.equal(normalizeTwilioStatus("completed"), "completed");

    assert.equal(
      shouldRetryVoiceFailure({ status: "busy", attempts: 1, maxAttempts: 2 }),
      true
    );
    assert.equal(
      shouldRetryVoiceFailure({ status: "failed", attempts: 2, maxAttempts: 2 }),
      false
    );
    assert.equal(
      shouldRetryVoiceFailure({ status: "no_answer", attempts: 1, maxAttempts: 2 }),
      false
    );
  });

  it("verifies Twilio HMAC-SHA1 webhook signatures accurately", () => {
    const authToken = "test-twilio-token";
    const url = "https://example.com/api/voice/status/job-1";
    const postParams = { CallSid: "CA123", CallStatus: "completed" };
    const expectedSig = crypto
      .createHmac("sha1", authToken)
      .update(`${url}CallSidCA123CallStatuscompleted`, "utf8")
      .digest("base64");

    assert.equal(
      verifyTwilioSignature({
        authToken,
        url,
        postParams,
        signatureHeader: expectedSig,
      }),
      true
    );
    assert.equal(
      verifyTwilioSignature({
        authToken,
        url,
        postParams: { ...postParams, CallStatus: "tampered" },
        signatureHeader: expectedSig,
      }),
      false
    );
  });

  it("fails loudly when Twilio creds are missing and computes voice metrics accurately", async () => {
    assert.throws(
      () =>
        new TwilioVoiceProvider({
          accountSid: "",
          authToken: "",
          fromPhoneNumber: "",
        }),
      VoiceProviderNotConfiguredError
    );

    const provider = new TwilioVoiceProvider({
      accountSid: "ACtest",
      authToken: "tok",
      fromPhoneNumber: "+15005550006",
      fetchFn: async () =>
        new Response(
          JSON.stringify({ sid: "CA999", status: "queued" }),
          { status: 201 }
        ),
    });
    const initiated = await provider.initiateCall({
      toPhone: "9876543210",
      twimlUrl: "https://example.com/twiml",
      statusCallbackUrl: "https://example.com/status",
      idempotencyKey: "k1",
    });
    assert.equal(initiated.providerCallSid, "CA999");

    const metrics = computeVoiceMetrics([
      { status: "completed", customer_intent: "reattempt_interest", answered_at: "2026-12-22T06:00:00Z" },
      { status: "completed", customer_intent: "opt_out", answered_at: "2026-12-22T06:05:00Z" },
      { status: "no_answer", customer_intent: null, answered_at: null },
      { status: "failed", customer_intent: null, answered_at: null },
    ]);
    assert.equal(metrics.initiated, 4);
    assert.equal(metrics.answered, 2);
    assert.equal(metrics.completed, 2);
    assert.equal(metrics.noAnswer, 1);
    assert.equal(metrics.failed, 1);
    assert.equal(metrics.responded, 2);
    assert.equal(metrics.conversionRatePercent, 25);
  });
});
