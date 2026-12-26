import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/db/admin";
import { getServerEnv } from "@/lib/env";
import {
  normalizeTwilioStatus,
  shouldRetryVoiceFailure,
  verifyTwilioSignature,
} from "@/lib/voice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Handles Twilio call status callbacks with signature validation and
 * duplicate callback protection.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ jobId: string }> }
) {
  const { jobId } = await context.params;
  const formData = await request.formData();
  const params: Record<string, string> = {};
  formData.forEach((v, k) => {
    params[k] = String(v);
  });

  const env = getServerEnv();
  if (env.TWILIO_AUTH_TOKEN) {
    const valid = verifyTwilioSignature({
      authToken: env.TWILIO_AUTH_TOKEN,
      url: request.url,
      postParams: params,
      signatureHeader: request.headers.get("x-twilio-signature"),
    });
    if (!valid) {
      return NextResponse.json({ error: "Invalid Twilio signature" }, { status: 403 });
    }
  }

  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    return NextResponse.json({ error: "Database not configured" }, { status: 503 });
  }

  const { data: job } = await supabase
    .from("voice_call_jobs")
    .select(
      "id,shipment_id,conversation_id,awb,attempts,max_attempts,processed_event_keys,answered_at"
    )
    .eq("id", jobId)
    .maybeSingle();

  if (!job) {
    return NextResponse.json({ error: "Voice job not found" }, { status: 404 });
  }

  const rawStatus = params.CallStatus ?? "failed";
  const status = normalizeTwilioStatus(rawStatus);
  const eventKey = `status:${params.CallSid ?? "local"}:${status}:${params.SequenceNumber ?? "0"}`;
  const processed = Array.isArray(job.processed_event_keys)
    ? (job.processed_event_keys as string[])
    : [];

  // Duplicate callback protection
  if (processed.includes(eventKey)) {
    return NextResponse.json({ ok: true, deduplicated: true });
  }

  const nowIso = new Date().toISOString();
  const patch: Record<string, unknown> = {
    status,
    processed_event_keys: [...processed, eventKey],
    updated_at: nowIso,
  };
  if (status === "answered" && !job.answered_at) patch.answered_at = nowIso;
  if (["completed", "no_answer", "busy", "failed", "cancelled"].includes(status)) {
    patch.completed_at = nowIso;
  }

  await supabase.from("voice_call_jobs").update(patch).eq("id", jobId);

  const eventTypeMap: Record<string, string> = {
    answered: "VOICE_CALL_ANSWERED",
    completed: "VOICE_CALL_COMPLETED",
    no_answer: "VOICE_NO_ANSWER",
    busy: "VOICE_BUSY",
    failed: "VOICE_FAILED",
  };
  const eventType = eventTypeMap[status];

  if (eventType) {
    const canRetry = shouldRetryVoiceFailure({
      status,
      attempts: Number(job.attempts ?? 1),
      maxAttempts: Number(job.max_attempts ?? 2),
    });

    await supabase.from("shipment_events").insert({
      shipment_id: job.shipment_id as string,
      awb: job.awb as string,
      source: "agent",
      event_type: eventType,
      detail_masked: canRetry
        ? `Voice status: ${status} (eligible for retry)`
        : `Voice status: ${status}`,
      dedupe_key: `voice:${jobId}:${eventKey}`,
      occurred_at: nowIso,
    });

    if (
      ["no_answer", "busy", "failed"].includes(status) &&
      !canRetry
    ) {
      await supabase
        .from("conversations")
        .update({ needs_human: true, state: "ESCALATED_OPS" })
        .eq("id", job.conversation_id as string);
    }
  }

  return NextResponse.json({ ok: true, status, deduplicated: false });
}
