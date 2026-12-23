import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerEnv } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/db/admin";
import { ndrEventSchema } from "@/lib/schemas/ndr";
import { maskPhone } from "@/lib/utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const webhookEnvelopeSchema = z.object({
  event: z.string().optional(),
  data: z.unknown().optional(),
});

/**
 * Webhook receiver for TMS `ndr.created` events.
 * Because the TMS webhook can occasionally drop events, polling via
 * POST /api/tms/sync remains the authoritative safety net.
 */
export async function POST(request: Request) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const envelope = webhookEnvelopeSchema.safeParse(rawBody);
  const candidate =
    envelope.success && envelope.data.data !== undefined
      ? envelope.data.data
      : rawBody;

  const parsed = ndrEventSchema.safeParse(candidate);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid NDR webhook payload", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase admin credentials are not configured" },
      { status: 503 }
    );
  }

  const env = getServerEnv();
  const phoneSalt = env.APP_ENCRYPTION_KEY ?? "dellivery-pilot-phone-salt";
  const e = parsed.data;
  const phoneHash = crypto
    .createHash("sha256")
    .update(`${phoneSalt}:${e.customer.phone}`)
    .digest("hex");

  const { data: shipment, error: shipErr } = await supabase
    .from("shipments")
    .upsert(
      {
        ndr_id: e.ndr_id,
        awb: e.awb,
        source: "tms_webhook",
        brand_name: e.brand,
        reason_code: e.reason_code,
        courier_remark: e.courier_remark,
        attempt_no: e.attempt_no,
        attempted_at: e.attempted_at,
        payment_mode: e.payment_mode,
        cod_amount: e.cod_amount,
        customer_name: e.customer.name,
        customer_phone: e.customer.phone,
        customer_phone_hash: phoneHash,
        customer_phone_masked: maskPhone(e.customer.phone),
        preferred_language: e.customer.preferred_language,
        address_line1: e.address.line1,
        address_landmark: e.address.landmark ?? null,
        address_city: e.address.city,
        address_pincode: e.address.pincode,
        items: e.items,
        ndr_status: e.status ?? "open",
        synced_at: new Date().toISOString(),
      },
      { onConflict: "ndr_id" }
    )
    .select("id,awb,ndr_id,reason_code,attempted_at")
    .single();

  if (shipErr || !shipment) {
    return NextResponse.json(
      { error: shipErr?.message ?? "Failed to persist webhook NDR" },
      { status: 500 }
    );
  }

  await supabase.from("shipment_events").upsert(
    {
      shipment_id: shipment.id as string,
      awb: shipment.awb as string,
      source: "tms",
      event_type: "DELIVERY_FAILED",
      detail_masked: shipment.reason_code as string,
      metadata: { ndr_id: shipment.ndr_id, source: "tms_webhook" },
      dedupe_key: `tms:${shipment.ndr_id}:DELIVERY_FAILED`,
      occurred_at: shipment.attempted_at as string,
    },
    { onConflict: "dedupe_key", ignoreDuplicates: true }
  );

  return NextResponse.json({ accepted: true, ndr_id: e.ndr_id, awb: e.awb });
}
