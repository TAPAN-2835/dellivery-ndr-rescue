import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getServerEnv } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/db/admin";
import { requireOpsOperator } from "@/lib/auth/ops-auth";
import { maskPhone } from "@/lib/utils";
import {
  DelliveryTmsClient,
  hashApiKey,
  SupabaseWritebackStore,
  TmsApiError,
} from "@/lib/tms";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function hashPhone(phone: string, salt: string): string {
  return crypto.createHash("sha256").update(`${salt}:${phone}`).digest("hex");
}

/**
 * Poll open NDR events from Dellivery TMS and upsert into Supabase.
 * Respects pagination, rate limiting (28 req/min), retries, and idempotency.
 */
export async function POST(request: Request) {
  const auth = await requireOpsOperator();
  if (auth.errorResponse) return auth.errorResponse;

  const env = getServerEnv();
  if (!env.TMS_API_KEY) {
    return NextResponse.json(
      { error: "TMS_API_KEY is not configured" },
      { status: 503 }
    );
  }

  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase admin credentials are not configured" },
      { status: 503 }
    );
  }

  let maxPages = 1;
  try {
    const body = (await request.json().catch(() => ({}))) as {
      max_pages?: number;
    };
    if (typeof body.max_pages === "number" && body.max_pages > 0) {
      maxPages = Math.min(40, Math.floor(body.max_pages));
    }
  } catch {
    // default maxPages = 1
  }

  try {
    const client = new DelliveryTmsClient({
      apiKey: env.TMS_API_KEY,
      baseUrl: env.TMS_BASE_URL,
      writebackStore: new SupabaseWritebackStore(() => createSupabaseAdminClient()),
    });

    const tenantHash = hashApiKey(env.TMS_API_KEY);
    const phoneSalt = env.APP_ENCRYPTION_KEY ?? "dellivery-pilot-phone-salt";
    const events = await client.listAllNdrs({
      status: "open",
      perPage: 50,
      maxPages,
    });

    if (events.length === 0) {
      return NextResponse.json({ synced: 0, pages_limit: maxPages });
    }

    const shipmentRows = events.map((e) => ({
      ndr_id: e.ndr_id,
      awb: e.awb,
      source: "tms_poll",
      tms_tenant_hash: tenantHash,
      brand_name: e.brand,
      reason_code: e.reason_code,
      courier_remark: e.courier_remark,
      attempt_no: e.attempt_no,
      attempted_at: e.attempted_at,
      payment_mode: e.payment_mode,
      cod_amount: e.cod_amount,
      customer_name: e.customer.name,
      customer_phone: e.customer.phone,
      customer_phone_hash: hashPhone(e.customer.phone, phoneSalt),
      customer_phone_masked: maskPhone(e.customer.phone),
      preferred_language: e.customer.preferred_language,
      address_line1: e.address.line1,
      address_landmark: e.address.landmark ?? null,
      address_city: e.address.city,
      address_pincode: e.address.pincode,
      items: e.items,
      ndr_status: "open",
      synced_at: new Date().toISOString(),
    }));

    const { data: upserted, error: upsertErr } = await supabase
      .from("shipments")
      .upsert(shipmentRows, { onConflict: "ndr_id" })
      .select("id,awb,ndr_id,reason_code,attempted_at");

    if (upsertErr) {
      return NextResponse.json({ error: upsertErr.message }, { status: 500 });
    }

    const timelineRows = (upserted ?? []).map((s) => ({
      shipment_id: s.id as string,
      awb: s.awb as string,
      source: "tms",
      event_type: "DELIVERY_FAILED",
      detail_masked: s.reason_code as string,
      metadata: { ndr_id: s.ndr_id, source: "tms_poll" },
      dedupe_key: `tms:${s.ndr_id}:DELIVERY_FAILED`,
      occurred_at: s.attempted_at as string,
    }));

    if (timelineRows.length > 0) {
      await supabase
        .from("shipment_events")
        .upsert(timelineRows, {
          onConflict: "dedupe_key",
          ignoreDuplicates: true,
        });
    }

    return NextResponse.json({
      synced: upserted?.length ?? 0,
      pages_limit: maxPages,
    });
  } catch (err) {
    if (err instanceof TmsApiError) {
      return NextResponse.json(
        { error: err.toSafeLog() },
        { status: err.status && err.status >= 400 ? err.status : 502 }
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "TMS sync failed" },
      { status: 500 }
    );
  }
}
