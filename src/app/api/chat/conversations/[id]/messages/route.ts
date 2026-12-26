import { NextResponse } from "next/server";
import { z } from "zod";
import {
  buildChatOrchestrator,
  getProcessedClientMessageCache,
  loadPublicChatConversation,
} from "@/lib/agent/chat-service";
import { TmsApiError } from "@/lib/tms";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const sendMessageSchema = z.object({
  text: z.string().trim().min(1, "Message cannot be empty").max(1000),
  clientMessageId: z.string().trim().min(1).max(100).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!id || id.length > 128) {
    return NextResponse.json(
      { error: "Invalid conversation ID" },
      { status: 400 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = sendMessageSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid message payload" },
      { status: 400 }
    );
  }

  const existing = await loadPublicChatConversation(id);
  if (!existing) {
    return NextResponse.json(
      { error: "Conversation not found" },
      { status: 404 }
    );
  }

  // Prevent duplicate submissions when a customer double-clicks or retries
  const dedupeCache = getProcessedClientMessageCache();
  const dedupeKey = parsed.data.clientMessageId
    ? `${id}:${parsed.data.clientMessageId}`
    : null;

  if (dedupeKey) {
    const prev = dedupeCache.get(dedupeKey);
    if (prev && prev.expiresAt > Date.now()) {
      const refreshed = await loadPublicChatConversation(id);
      return NextResponse.json({
        conversation: refreshed ?? existing,
        replies: [],
        deduplicated: true,
      });
    }
  }

  try {
    const { orchestrator } = await buildChatOrchestrator(id);
    const turn = await orchestrator.handleCustomerMessage(id, parsed.data.text);

    if (dedupeKey) {
      dedupeCache.set(dedupeKey, {
        replyIds: [],
        expiresAt: Date.now() + 5 * 60_000,
      });
    }

    const updated = await loadPublicChatConversation(id);
    return NextResponse.json({
      conversation: updated ?? existing,
      replies: turn.messages,
      deduplicated: false,
    });
  } catch (err) {
    if (err instanceof TmsApiError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status && err.status >= 400 ? err.status : 502 }
      );
    }
    const msg = err instanceof Error ? err.message : "Failed to send message";
    const status = msg.includes("not configured") ? 503 : 500;
    return NextResponse.json({ error: msg }, { status });
  }
}
