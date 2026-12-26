import { NextResponse } from "next/server";
import { getServerEnv } from "@/lib/env";
import {
  evalMessageRequestSchema,
  evalMessagesResponseSchema,
} from "@/lib/schemas/conversation";
import {
  buildEvalOrchestrator,
  resolveEvalSession,
} from "@/lib/agent/eval-registry";
import { TmsApiError } from "@/lib/tms";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * REQUIRED EVALUATOR CONTRACT:
 * POST /api/eval/conversations/{id}/messages
 * Request:  { "text": "..." }
 * Response: { "messages": [{ "text": "..." }] }
 *
 * Waits synchronously until the agent completes understanding, validation,
 * and any TMS write-back + verification.
 * Gated strictly by ENABLE_EVAL_ENDPOINTS=true.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const env = getServerEnv();
  if (!env.ENABLE_EVAL_ENDPOINTS) {
    return NextResponse.json(
      { error: "Eval endpoints are disabled" },
      { status: 404 }
    );
  }

  const { id } = await context.params;
  if (!id) {
    return NextResponse.json(
      { error: "Missing conversation id" },
      { status: 400 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = evalMessageRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request payload", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const session = await resolveEvalSession(id);
  if (!session) {
    return NextResponse.json(
      { error: "Eval conversation session not found" },
      { status: 404 }
    );
  }

  try {
    const { orchestrator } = buildEvalOrchestrator(
      session.tmsApiKey,
      session.tmsBaseUrl
    );
    const result = await orchestrator.handleCustomerMessage(
      id,
      parsed.data.text
    );

    const payload = evalMessagesResponseSchema.parse({
      messages: result.messages,
    });

    return NextResponse.json(payload);
  } catch (err) {
    if (err instanceof TmsApiError) {
      return NextResponse.json(
        { error: err.toSafeLog() },
        { status: err.status && err.status >= 400 ? err.status : 502 }
      );
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to process message",
      },
      { status: 500 }
    );
  }
}
