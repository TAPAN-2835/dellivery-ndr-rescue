import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/db/admin";
import { requireOpsOperator } from "@/lib/auth/ops-auth";
import { containsForbiddenPromise, redactForLogs } from "@/lib/safety";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const operatorMsgSchema = z.object({
  text: z.string().trim().min(1, "Reply cannot be empty").max(1000),
});

/**
 * Send a manual operator reply on a conversation owned by a human operator.
 * Strictly blocks replies on opted-out shipments and checks no-promise rules.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireOpsOperator();
  if (auth.errorResponse) return auth.errorResponse;
  const { operator } = auth;

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = operatorMsgSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid reply" },
      { status: 400 }
    );
  }

  const promiseCheck = containsForbiddenPromise(parsed.data.text);
  if (promiseCheck.violated) {
    return NextResponse.json(
      {
        error:
          "Blocked by brand safety policy: operator replies cannot promise refunds, discounts, or free delivery.",
      },
      { status: 422 }
    );
  }

  const supabase = createSupabaseAdminClient()!;
  const { data: conv, error: fetchErr } = await supabase
    .from("conversations")
    .select(
      "id,shipment_id,awb,control_mode,language,state,shipments ( opted_out, customer_phone, address_line1 )"
    )
    .eq("id", id)
    .maybeSingle();

  if (fetchErr || !conv) {
    return NextResponse.json(
      { error: fetchErr?.message ?? "Conversation not found" },
      { status: fetchErr ? 500 : 404 }
    );
  }

  const ship = Array.isArray(conv.shipments)
    ? conv.shipments[0]
    : conv.shipments;

  if (conv.state === "OPTED_OUT" || ship?.opted_out) {
    return NextResponse.json(
      { error: "Cannot message customer: shipment has opted out (STOP)." },
      { status: 409 }
    );
  }

  if (conv.control_mode !== "human") {
    return NextResponse.json(
      { error: "Take over the conversation before sending a human reply." },
      { status: 409 }
    );
  }

  const nowIso = new Date().toISOString();
  const redacted = redactForLogs(parsed.data.text, {
    phone: ship?.customer_phone as string | undefined,
    storedAddressLine1: ship?.address_line1 as string | undefined,
  });

  const { data: inserted, error: insErr } = await supabase
    .from("messages")
    .insert({
      conversation_id: id,
      direction: "outbound",
      sender: "human",
      body: parsed.data.text,
      redacted_body: redacted,
      language: conv.language as string,
      intent: "human_reply",
      safety_flags: { operator_email: operator.email },
      created_at: nowIso,
    })
    .select("id,conversation_id,direction,sender,body,redacted_body,language,intent,created_at")
    .single();

  if (insErr) {
    return NextResponse.json({ error: insErr.message }, { status: 500 });
  }

  await Promise.all([
    supabase
      .from("conversations")
      .update({ last_message_at: nowIso, updated_at: nowIso })
      .eq("id", id),
    supabase.from("shipment_events").insert({
      shipment_id: conv.shipment_id as string,
      awb: conv.awb as string,
      source: "ops",
      event_type: "HUMAN_REPLY_SENT",
      detail_masked: `Reply sent by ${operator.fullName}`,
      metadata: { conversation_id: id, operator_id: operator.id },
      occurred_at: nowIso,
    }),
  ]);

  return NextResponse.json({ message: inserted });
}
