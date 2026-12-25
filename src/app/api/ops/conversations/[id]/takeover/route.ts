import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/db/admin";
import { requireOpsOperator } from "@/lib/auth/ops-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Pause automated AI responses and assign the conversation to the signed-in operator.
 */
export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireOpsOperator();
  if (auth.errorResponse) return auth.errorResponse;
  const { operator } = auth;

  const { id } = await context.params;
  const supabase = createSupabaseAdminClient()!;

  const { data: conv, error: fetchErr } = await supabase
    .from("conversations")
    .select("id,shipment_id,awb,control_mode")
    .eq("id", id)
    .maybeSingle();

  if (fetchErr || !conv) {
    return NextResponse.json(
      { error: fetchErr?.message ?? "Conversation not found" },
      { status: fetchErr ? 500 : 404 }
    );
  }

  const nowIso = new Date().toISOString();

  const { error: updErr } = await supabase
    .from("conversations")
    .update({
      control_mode: "human",
      needs_human: true,
      assigned_ops_user_id: operator.id,
      updated_at: nowIso,
    })
    .eq("id", id);

  if (updErr) {
    return NextResponse.json({ error: updErr.message }, { status: 500 });
  }

  await Promise.all([
    supabase.from("messages").insert({
      conversation_id: id,
      direction: "system",
      sender: "system",
      body: `${operator.fullName} took over this conversation. Automated AI replies are paused.`,
      redacted_body: `${operator.fullName} took over this conversation.`,
      intent: "human_takeover",
      created_at: nowIso,
    }),
    supabase.from("shipment_events").insert({
      shipment_id: conv.shipment_id as string,
      awb: conv.awb as string,
      source: "ops",
      event_type: "HUMAN_TAKEOVER",
      detail_masked: `Taken over by ${operator.fullName} (${operator.role})`,
      metadata: {
        conversation_id: id,
        operator_id: operator.id,
        operator_email: operator.email,
      },
      occurred_at: nowIso,
    }),
  ]);

  return NextResponse.json({
    ok: true,
    control_mode: "human",
    operator: { name: operator.fullName, email: operator.email, role: operator.role },
  });
}
