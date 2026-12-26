import { NextResponse } from "next/server";
import { getServerEnv } from "@/lib/env";
import {
  evalCreateConversationRequestSchema,
  evalCreateConversationResponseSchema,
} from "@/lib/schemas/conversation";
import {
  resolveEvalNdrAndOrchestrator,
  saveEvalSession,
} from "@/lib/agent/eval-registry";
import { TmsApiError } from "@/lib/tms";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * REQUIRED EVALUATOR CONTRACT:
 * POST /api/eval/conversations
 * Request:  { "awb": "...", "tms_api_key": "..." }
 * Response: { "conversation_id": "...", "messages": [{ "text": "..." }] }
 *
 * Gated strictly by ENABLE_EVAL_ENDPOINTS=true.
 */
export async function POST(request: Request) {
  const env = getServerEnv();
  if (!env.ENABLE_EVAL_ENDPOINTS) {
    return NextResponse.json(
      { error: "Eval endpoints are disabled" },
      { status: 404 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = evalCreateConversationRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request payload", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  try {
    const { orchestrator, tmsClient, tmsBaseUrl, ndr } =
      await resolveEvalNdrAndOrchestrator(
        parsed.data.awb,
        parsed.data.tms_api_key
      );
    if (!ndr) {
      return NextResponse.json(
        { error: `No NDR found for AWB ${parsed.data.awb}` },
        { status: 404 }
      );
    }

    const shipmentSnap = await tmsClient.getShipment(parsed.data.awb);

    const result = await orchestrator.startConversation({
      channel: "eval",
      shipment: {
        awb: ndr.awb,
        ndrId: ndr.ndr_id,
        brand: ndr.brand,
        reasonCode: ndr.reason_code,
        courierRemark: ndr.courier_remark,
        codAmount: ndr.cod_amount,
        customerName: ndr.customer.name,
        customerPhone: ndr.customer.phone,
        preferredLanguage: ndr.customer.preferred_language,
        address: shipmentSnap.address,
        items: ndr.items,
        optedOut: shipmentSnap.opted_out,
      },
    });

    await saveEvalSession(result.conversationId, {
      tmsApiKey: parsed.data.tms_api_key,
      tmsBaseUrl,
      awb: ndr.awb,
      createdAt: Date.now(),
    });

    const payload = evalCreateConversationResponseSchema.parse({
      conversation_id: result.conversationId,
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
          err instanceof Error ? err.message : "Failed to start conversation",
      },
      { status: 500 }
    );
  }
}
