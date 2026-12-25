import crypto from "node:crypto";
import type { SupportedLanguage } from "@/lib/schemas/ndr";

export type VoiceCallStatus =
  | "queued"
  | "initiated"
  | "ringing"
  | "answered"
  | "completed"
  | "no_answer"
  | "busy"
  | "failed"
  | "cancelled";

export type VoiceCustomerIntent =
  | "reattempt_interest"
  | "prepaid_interest"
  | "rto_request"
  | "opt_out"
  | "invalid_or_ambiguous";

export interface VoiceCallEligibilityInput {
  optedOut: boolean;
  phoneOptedOutGlobal: boolean;
  reminderCount: number;
  conversationState: string;
  conversationOutcome: string | null;
  shipmentTmsStatus: string;
  hasExistingCall: boolean;
  brandVoiceEnabled?: boolean;
  now?: Date;
  callingStartHourIst?: number; // default 9 (09:00 IST)
  callingEndHourIst?: number; // default 20 (20:00 IST)
}

export interface VoiceCallEligibilityResult {
  eligible: boolean;
  reason: string | null;
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export function getHourInIst(now: Date = new Date()): number {
  const shifted = new Date(now.getTime() + IST_OFFSET_MS);
  return shifted.getUTCHours();
}

/**
 * Deterministic outbound voice eligibility checker.
 * Voice fallback NEVER bypasses STOP opt-outs, completed/RTO shipments,
 * prior voice attempts, or Indian telecom calling hours (09:00–20:00 IST).
 */
export function checkVoiceCallEligibility(
  input: VoiceCallEligibilityInput
): VoiceCallEligibilityResult {
  if (input.optedOut || input.phoneOptedOutGlobal || input.conversationState === "OPTED_OUT") {
    return { eligible: false, reason: "OPTED_OUT" };
  }

  if (
    ["RESOLVED", "CLOSED_ABUSE"].includes(input.conversationState) ||
    ["REATTEMPT_SCHEDULED", "RTO_CONFIRMED", "DELIVERED"].includes(
      input.shipmentTmsStatus
    )
  ) {
    return { eligible: false, reason: "ALREADY_RESOLVED_OR_RTO" };
  }

  if (input.hasExistingCall) {
    return { eligible: false, reason: "ALREADY_CALLED" };
  }

  if (input.brandVoiceEnabled === false) {
    return { eligible: false, reason: "BRAND_VOICE_DISABLED" };
  }

  if (input.reminderCount < 1) {
    return { eligible: false, reason: "REMINDER_NOT_YET_SENT" };
  }

  if (
    input.conversationState !== "REMINDER_SENT" &&
    !(input.conversationState === "ESCALATED_OPS" && input.conversationOutcome === "no_reply")
  ) {
    return { eligible: false, reason: "NOT_NON_RESPONSIVE" };
  }

  const startHour = input.callingStartHourIst ?? 9;
  const endHour = input.callingEndHourIst ?? 20;
  const hourIst = getHourInIst(input.now);
  if (hourIst < startHour || hourIst >= endHour) {
    return { eligible: false, reason: "OUTSIDE_CALLING_HOURS_IST" };
  }

  return { eligible: true, reason: null };
}

export function buildVoiceIdempotencyKey(conversationId: string, awb: string): string {
  const hash = crypto
    .createHash("sha256")
    .update(`voice:${conversationId}:${awb.trim().toUpperCase()}`)
    .digest("hex")
    .slice(0, 28);
  return `dlv_voice_${hash}`;
}

export interface VoiceMetrics {
  initiated: number;
  answered: number;
  completed: number;
  noAnswer: number;
  busy: number;
  failed: number;
  responded: number;
  conversionRatePercent: number | null;
}

export function computeVoiceMetrics(
  jobs: Array<{
    status: VoiceCallStatus;
    customer_intent: VoiceCustomerIntent | null;
    answered_at: string | null;
  }>
): VoiceMetrics {
  const initiated = jobs.filter((j) => j.status !== "queued" && j.status !== "cancelled").length;
  const answered = jobs.filter((j) => j.answered_at !== null || j.status === "answered" || j.status === "completed").length;
  const completed = jobs.filter((j) => j.status === "completed").length;
  const noAnswer = jobs.filter((j) => j.status === "no_answer").length;
  const busy = jobs.filter((j) => j.status === "busy").length;
  const failed = jobs.filter((j) => j.status === "failed").length;
  const responded = jobs.filter(
    (j) =>
      j.customer_intent !== null &&
      j.customer_intent !== "invalid_or_ambiguous"
  ).length;
  const converted = jobs.filter((j) =>
    ["reattempt_interest", "prepaid_interest"].includes(j.customer_intent ?? "")
  ).length;

  return {
    initiated,
    answered,
    completed,
    noAnswer,
    busy,
    failed,
    responded,
    conversionRatePercent:
      initiated > 0 ? Math.round((converted / initiated) * 1000) / 10 : null,
  };
}

export function mapDtmfOrSpeechToIntent(params: {
  digit?: string | null;
  speech?: string | null;
}): VoiceCustomerIntent {
  const digit = (params.digit ?? "").trim();
  if (digit === "1") return "reattempt_interest";
  if (digit === "2") return "prepaid_interest";
  if (digit === "3") return "rto_request";
  if (digit === "9") return "opt_out";

  const speech = (params.speech ?? "").trim().toLowerCase();
  if (/\b(?:stop|unsubscribe|opt out|band karo)\b|நிறுத்து|रोको/i.test(speech)) {
    return "opt_out";
  }
  if (/\b(?:reattempt|reschedule|tomorrow|deliver)\b|कल|நாளை/i.test(speech)) {
    return "reattempt_interest";
  }
  if (/\b(?:prepaid|online|upi|link)\b|ऑनलाइन|ஆன்லைன்/i.test(speech)) {
    return "prepaid_interest";
  }
  if (/\b(?:cancel|return|rto)\b|रद्द|ரத்து/i.test(speech)) {
    return "rto_request";
  }

  return "invalid_or_ambiguous";
}

export function normalizeTwilioStatus(rawStatus: string): VoiceCallStatus {
  const s = rawStatus.trim().toLowerCase();
  switch (s) {
    case "queued":
      return "queued";
    case "initiated":
      return "initiated";
    case "ringing":
      return "ringing";
    case "in-progress":
    case "answered":
      return "answered";
    case "completed":
      return "completed";
    case "no-answer":
    case "no_answer":
      return "no_answer";
    case "busy":
      return "busy";
    case "canceled":
    case "cancelled":
      return "cancelled";
    default:
      return "failed";
  }
}

export function shouldRetryVoiceFailure(params: {
  status: VoiceCallStatus;
  attempts: number;
  maxAttempts: number;
}): boolean {
  return (
    (params.status === "failed" || params.status === "busy") &&
    params.attempts < params.maxAttempts
  );
}

export type { SupportedLanguage };
