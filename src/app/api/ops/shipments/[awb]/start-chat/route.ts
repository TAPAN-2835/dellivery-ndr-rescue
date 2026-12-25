import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/db/admin";
import { loadBrandPolicyFromSupabase } from "@/lib/brands/supabase-provider";
import { requireOpsOperator } from "@/lib/auth/ops-auth";
import { getServerEnv } from "@/lib/env";
import {
  createAgentTools,
  GeminiLlmProvider,
  NdrConversationOrchestrator,
  SupabaseConversationStore,
} from "@/lib/agent";
import { DelliveryTmsClient, SupabaseWritebackStore } from "@/lib/tms";
import type { NdrReasonCode, SupportedLanguage } from "@/lib/schemas/ndr";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Start a real outbound NDR rescue conversation for a persisted shipment.
 * Uses the exact same NdrConversationOrchestrator as eval and customer chat.
 */
export async function POST(
  _request: Request,
  context: { params: Promise<{ awb: string }> }
) {
  const auth = await requireOpsOperator();
  if (auth.errorResponse) return auth.errorResponse;

  const { awb } = await context.params;
  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase credentials are not configured" },
      { status: 503 }
    );
  }

  const { data: ship, error } = await supabase
    .from("shipments")
    .select("*")
    .eq("awb", awb)
    .maybeSingle();

  if (error || !ship) {
    return NextResponse.json(
      { error: error?.message ?? `Shipment ${awb} not found` },
      { status: error ? 500 : 404 }
    );
  }

  // Return existing active conversation if one is already open
  const { data: existing } = await supabase
    .from("conversations")
    .select("id")
    .eq("awb", awb)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (existing?.id) {
    return NextResponse.json({
      conversationId: existing.id as string,
      existing: true,
    });
  }

  const env = getServerEnv();
  const tmsClient = new DelliveryTmsClient({
    apiKey: env.TMS_API_KEY ?? "pending-tms-key",
    baseUrl: env.TMS_BASE_URL,
    writebackStore: new SupabaseWritebackStore(() => createSupabaseAdminClient()),
  });

  // Note: Opener generation does not invoke Gemini; live follow-up turns require GEMINI_API_KEY
  const llm = env.GEMINI_API_KEY
    ? new GeminiLlmProvider({ apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL })
    : {
        async understand() {
          throw new Error("GEMINI_API_KEY is not configured");
        },
      };

  const orchestrator = new NdrConversationOrchestrator({
    llm,
    tools: createAgentTools(tmsClient),
    store: new SupabaseConversationStore(() => createSupabaseAdminClient()),
    brandConfigProvider: loadBrandPolicyFromSupabase,
  });

  const started = await orchestrator.startConversation({
    channel: "web",
    shipment: {
      awb: ship.awb as string,
      ndrId: ship.ndr_id as string,
      brand: ship.brand_name as string,
      reasonCode: ship.reason_code as NdrReasonCode,
      courierRemark: (ship.courier_remark ?? "") as string,
      codAmount: Number(ship.cod_amount ?? 0),
      customerName: ship.customer_name as string,
      customerPhone: ship.customer_phone as string,
      preferredLanguage: (ship.preferred_language ?? null) as SupportedLanguage | null,
      address: {
        line1: ship.address_line1 as string,
        landmark: (ship.address_landmark ?? undefined) as string | undefined,
        city: ship.address_city as string,
        pincode: ship.address_pincode as string,
      },
      items: (ship.items ?? []) as Array<{ sku: string; name: string; qty: number }>,
      optedOut: Boolean(ship.opted_out),
    },
  });

  return NextResponse.json({
    conversationId: started.conversationId,
    existing: false,
    state: started.state,
  });
}
