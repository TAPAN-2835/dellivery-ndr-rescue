import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/db/admin";
import { buildReminderMessage } from "@/lib/agent/messages";
import type { SupportedLanguage } from "@/lib/schemas/ndr";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const REMINDER_AFTER_MINUTES = 30;
const ESCALATE_AFTER_MINUTES = 60;

/**
 * Background reminder & no-reply escalation job (invoked by Vercel Cron).
 * Enforces strictly ONE automated reminder per unanswered conversation before
 * handing off to the Ops Console human queue.
 */
export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret && process.env.NODE_ENV === "production") {
    return NextResponse.json(
      { error: "CRON_SECRET is not configured" },
      { status: 503 }
    );
  }
  if (cronSecret) {
    const auth = request.headers.get("authorization");
    if (auth !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase credentials are not configured" },
      { status: 503 }
    );
  }

  const now = Date.now();
  const reminderCutoff = new Date(
    now - REMINDER_AFTER_MINUTES * 60_000
  ).toISOString();
  const escalateCutoff = new Date(
    now - ESCALATE_AFTER_MINUTES * 60_000
  ).toISOString();

  // 1. Send single reminder for unanswered AWAITING_CUSTOMER conversations
  const { data: dueReminders } = await supabase
    .from("conversations")
    .select("id,shipment_id,awb,language,reminder_count,shipments ( opted_out )")
    .eq("state", "AWAITING_CUSTOMER")
    .eq("control_mode", "ai")
    .eq("reminder_count", 0)
    .lt("last_message_at", reminderCutoff)
    .limit(25);

  let remindersSent = 0;
  for (const row of dueReminders ?? []) {
    const ship = Array.isArray(row.shipments)
      ? row.shipments[0]
      : row.shipments;
    if (ship?.opted_out) continue;

    const nowIso = new Date().toISOString();
    const lang = (row.language ?? "en") as SupportedLanguage;
    const text = buildReminderMessage(lang, row.awb as string);

    // Atomic conditional update ensures max 1 reminder even under concurrent runs
    const { data: updated } = await supabase
      .from("conversations")
      .update({
        reminder_count: 1,
        state: "REMINDER_SENT",
        last_message_at: nowIso,
        updated_at: nowIso,
      })
      .eq("id", row.id as string)
      .eq("reminder_count", 0)
      .select("id")
      .maybeSingle();

    if (!updated) continue;

    await Promise.all([
      supabase.from("messages").insert({
        conversation_id: row.id as string,
        direction: "outbound",
        sender: "agent",
        body: text,
        redacted_body: text,
        language: lang,
        intent: "reminder",
        created_at: nowIso,
      }),
      supabase.from("agent_reminders").upsert(
        {
          conversation_id: row.id as string,
          shipment_id: row.shipment_id as string,
          reminder_no: 1,
          status: "sent",
          scheduled_for: nowIso,
          sent_at: nowIso,
        },
        { onConflict: "conversation_id,reminder_no", ignoreDuplicates: true }
      ),
      supabase.from("shipment_events").insert({
        shipment_id: row.shipment_id as string,
        awb: row.awb as string,
        source: "agent",
        event_type: "REMINDER_SENT",
        detail_masked: "Sent single automated reminder (1/1)",
        occurred_at: nowIso,
      }),
    ]);

    remindersSent += 1;
  }

  // 2. Escalate conversations still unanswered after 1 reminder
  const { data: dueEscalations } = await supabase
    .from("conversations")
    .select("id,shipment_id,awb")
    .eq("state", "REMINDER_SENT")
    .eq("control_mode", "ai")
    .lt("last_message_at", escalateCutoff)
    .limit(25);

  let escalated = 0;
  for (const row of dueEscalations ?? []) {
    const nowIso = new Date().toISOString();
    await supabase
      .from("conversations")
      .update({
        state: "ESCALATED_OPS",
        outcome: "no_reply",
        needs_human: true,
        updated_at: nowIso,
      })
      .eq("id", row.id as string);

    await supabase.from("shipment_events").insert({
      shipment_id: row.shipment_id as string,
      awb: row.awb as string,
      source: "agent",
      event_type: "ESCALATED_NO_REPLY",
      detail_masked: "No reply after 1 reminder — handed to ops desk",
      occurred_at: nowIso,
    });
    escalated += 1;
  }

  return NextResponse.json({
    ok: true,
    remindersSent,
    escalated,
  });
}
