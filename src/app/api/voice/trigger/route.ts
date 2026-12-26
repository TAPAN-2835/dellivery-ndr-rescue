import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/db/admin";
import { requireOpsOperator } from "@/lib/auth/ops-auth";
import { getServerEnv } from "@/lib/env";
import {
  buildVoiceIdempotencyKey,
  checkVoiceCallEligibility,
  TwilioVoiceProvider,
} from "@/lib/voice";
import { maskPhone } from "@/lib/utils";
import type { SupportedLanguage } from "@/lib/schemas/ndr";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const triggerSchema = z.object({
  conversationId: z.string().min(1),
});

/**
 * Trigger an outbound voice fallback call for an eligible non-responsive conversation.
 * Never simulates success when Twilio credentials are absent (returns 503).
 */
export async function POST(request: Request) {
  const auth = await requireOpsOperator();
  if (auth.errorResponse) return auth.errorResponse;

  const env = getServerEnv();
  if (
    !env.TWILIO_ACCOUNT_SID ||
    !env.TWILIO_AUTH_TOKEN ||
    !env.TWILIO_PHONE_NUMBER
  ) {
    return NextResponse.json(
      {
        error:
          "Twilio voice provider is not configured (set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER).",
      },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = triggerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "conversationId is required" },
      { status: 400 }
    );
  }

  const supabase = createSupabaseAdminClient()!;
  const { data: conv, error: convErr } = await supabase
    .from("conversations")
    .select(
      "id,shipment_id,awb,state,outcome,language,reminder_count,shipments ( brand_name,customer_phone,customer_phone_hash,opted_out,tms_status )"
    )
    .eq("id", parsed.data.conversationId)
    .maybeSingle();

  if (convErr || !conv) {
    return NextResponse.json(
      { error: convErr?.message ?? "Conversation not found" },
      { status: convErr ? 500 : 404 }
    );
  }

  const ship = Array.isArray(conv.shipments)
    ? conv.shipments[0]
    : conv.shipments;
  if (!ship) {
    return NextResponse.json({ error: "Shipment not found" }, { status: 404 });
  }

  const idempotencyKey = buildVoiceIdempotencyKey(
    conv.id as string,
    conv.awb as string
  );

  const [{ data: globalOptOut }, { data: existingCall }, { data: brandRow }] =
    await Promise.all([
      supabase
        .from("opt_outs")
        .select("id")
        .eq("phone_hash", ship.customer_phone_hash as string)
        .maybeSingle(),
      supabase
        .from("voice_call_jobs")
        .select("id,status,provider_call_sid")
        .eq("idempotency_key", idempotencyKey)
        .maybeSingle(),
      supabase
        .from("brand_configs")
        .select("voice_fallback_enabled,is_active")
        .eq("brand_name", ship.brand_name as string)
        .maybeSingle(),
    ]);

  const eligibility = checkVoiceCallEligibility({
    optedOut: Boolean(ship.opted_out),
    phoneOptedOutGlobal: Boolean(globalOptOut?.id),
    reminderCount: Number(conv.reminder_count ?? 0),
    conversationState: conv.state as string,
    conversationOutcome: (conv.outcome ?? null) as string | null,
    shipmentTmsStatus: ship.tms_status as string,
    hasExistingCall: Boolean(existingCall?.id),
    brandVoiceEnabled:
      brandRow && brandRow.is_active !== false
        ? Boolean(brandRow.voice_fallback_enabled)
        : true,
  });

  if (!eligibility.eligible) {
    return NextResponse.json(
      {
        error: `Conversation is not eligible for outbound voice fallback (${eligibility.reason})`,
        reason: eligibility.reason,
      },
      { status: 409 }
    );
  }

  const nowIso = new Date().toISOString();
  const { data: job, error: insErr } = await supabase
    .from("voice_call_jobs")
    .insert({
      shipment_id: conv.shipment_id as string,
      conversation_id: conv.id as string,
      awb: conv.awb as string,
      idempotency_key: idempotencyKey,
      provider: "twilio",
      phone_masked: maskPhone(ship.customer_phone as string),
      language: (conv.language ?? "en") as SupportedLanguage,
      status: "queued",
      attempts: 1,
      scheduled_for: nowIso,
    })
    .select("id")
    .single();

  if (insErr || !job) {
    return NextResponse.json(
      { error: insErr?.message ?? "Failed to create voice job" },
      { status: 500 }
    );
  }

  const webhookBase = process.env.TWILIO_WEBHOOK_BASE_URL?.trim().replace(/\/+$/, "");
  const origin = webhookBase || new URL(request.url).origin;
  const provider = new TwilioVoiceProvider({
    accountSid: env.TWILIO_ACCOUNT_SID,
    authToken: env.TWILIO_AUTH_TOKEN,
    fromPhoneNumber: env.TWILIO_PHONE_NUMBER,
  });

  try {
    const call = await provider.initiateCall({
      toPhone: ship.customer_phone as string,
      twimlUrl: `${origin}/api/voice/twiml/${job.id as string}`,
      statusCallbackUrl: `${origin}/api/voice/status/${job.id as string}`,
      idempotencyKey,
    });

    await Promise.all([
      supabase
        .from("voice_call_jobs")
        .update({
          provider_call_sid: call.providerCallSid,
          status: "initiated",
          initiated_at: nowIso,
        })
        .eq("id", job.id as string),
      supabase.from("shipment_events").insert({
        shipment_id: conv.shipment_id as string,
        awb: conv.awb as string,
        source: "agent",
        event_type: "VOICE_CALL_INITIATED",
        detail_masked: `Outbound voice fallback initiated (${conv.language as string})`,
        metadata: {
          voice_job_id: job.id,
          idempotency_key: idempotencyKey,
          provider: "twilio",
        },
        dedupe_key: `voice:${idempotencyKey}:initiated`,
        occurred_at: nowIso,
      }),
    ]);

    return NextResponse.json({
      jobId: job.id,
      providerCallSid: call.providerCallSid,
      status: "initiated",
      idempotencyKey,
    });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "Twilio error";
    await Promise.all([
      supabase
        .from("voice_call_jobs")
        .update({ status: "failed", error_message: errMsg })
        .eq("id", job.id as string),
      supabase.from("shipment_events").insert({
        shipment_id: conv.shipment_id as string,
        awb: conv.awb as string,
        source: "agent",
        event_type: "VOICE_FAILED",
        detail_masked: `Outbound voice initiation failed: ${errMsg}`,
        occurred_at: nowIso,
      }),
    ]);
    return NextResponse.json({ error: errMsg }, { status: 502 });
  }
}
