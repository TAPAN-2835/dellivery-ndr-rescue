import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/db/admin";
import { getServerEnv } from "@/lib/env";
import {
  buildClosingTwiml,
  mapDtmfOrSpeechToIntent,
  verifyTwilioSignature,
} from "@/lib/voice";
import type { SupportedLanguage } from "@/lib/schemas/ndr";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Handles Twilio <Gather> DTMF / speech responses.
 * - Verifies X-Twilio-Signature when TWILIO_AUTH_TOKEN is configured.
 * - Deduplicates repeated callbacks via CallSid + gather key.
 * - Honors STOP (digit 9) immediately.
 * - Never executes unconfirmed TMS re-attempt/RTO blindly from ambiguous voice input.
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
      "id,shipment_id,conversation_id,awb,language,processed_event_keys,shipments ( customer_phone_hash )"
    )
    .eq("id", jobId)
    .maybeSingle();

  if (!job) {
    return NextResponse.json({ error: "Voice job not found" }, { status: 404 });
  }

  const lang = (job.language ?? "en") as SupportedLanguage;
  const callbackKey = `gather:${params.CallSid ?? "local"}:${params.Digits ?? ""}:${params.SpeechResult ?? ""}`;
  const processed = Array.isArray(job.processed_event_keys)
    ? (job.processed_event_keys as string[])
    : [];

  if (processed.includes(callbackKey)) {
    return new NextResponse(buildClosingTwiml(lang, "duplicate"), {
      status: 200,
      headers: { "Content-Type": "text/xml; charset=utf-8" },
    });
  }

  const intent = mapDtmfOrSpeechToIntent({
    digit: params.Digits ?? null,
    speech: params.SpeechResult ?? null,
  });
  const nowIso = new Date().toISOString();
  const ship = Array.isArray(job.shipments) ? job.shipments[0] : job.shipments;

  await supabase
    .from("voice_call_jobs")
    .update({
      dtmf_digit: params.Digits ?? null,
      speech_result: params.SpeechResult ?? null,
      customer_intent: intent,
      processed_event_keys: [...processed, callbackKey],
      updated_at: nowIso,
    })
    .eq("id", jobId);

  if (intent === "opt_out") {
    if (ship?.customer_phone_hash) {
      await supabase.from("opt_outs").upsert(
        {
          phone_hash: ship.customer_phone_hash as string,
          awb: job.awb as string,
          shipment_id: job.shipment_id as string,
          conversation_id: job.conversation_id as string,
          source: "customer_message",
          trigger_phrase_masked: "voice_dtmf_9",
          tms_synced: false,
        },
        { onConflict: "phone_hash" }
      );
    }
    await Promise.all([
      supabase
        .from("shipments")
        .update({ opted_out: true })
        .eq("id", job.shipment_id as string),
      supabase
        .from("conversations")
        .update({ state: "OPTED_OUT", outcome: "opt_out", resolved_at: nowIso })
        .eq("id", job.conversation_id as string),
      supabase.from("shipment_events").insert({
        shipment_id: job.shipment_id as string,
        awb: job.awb as string,
        source: "agent",
        event_type: "CUSTOMER_OPTED_OUT",
        detail_masked: "Opted out via outbound voice call (digit 9)",
        occurred_at: nowIso,
      }),
    ]);
  } else if (intent === "invalid_or_ambiguous") {
    await Promise.all([
      supabase
        .from("conversations")
        .update({ needs_human: true, state: "ESCALATED_OPS" })
        .eq("id", job.conversation_id as string),
      supabase.from("shipment_events").insert({
        shipment_id: job.shipment_id as string,
        awb: job.awb as string,
        source: "agent",
        event_type: "VOICE_INVALID_RESPONSE",
        detail_masked: "Ambiguous or invalid voice response — flagged for ops (no TMS write)",
        occurred_at: nowIso,
      }),
    ]);
  } else {
    // Resume existing conversation workflow safely for explicit slot/confirmation!
    await Promise.all([
      supabase
        .from("conversations")
        .update({
          state: "AWAITING_CUSTOMER",
          needs_human: false,
          last_message_at: nowIso,
        })
        .eq("id", job.conversation_id as string),
      supabase.from("shipment_events").insert({
        shipment_id: job.shipment_id as string,
        awb: job.awb as string,
        source: "agent",
        event_type: "VOICE_RESPONSE_RECEIVED",
        detail_masked: `Voice preference captured: ${intent} (resuming chat confirmation)`,
        occurred_at: nowIso,
      }),
    ]);
  }

  return new NextResponse(buildClosingTwiml(lang, intent), {
    status: 200,
    headers: { "Content-Type": "text/xml; charset=utf-8" },
  });
}
