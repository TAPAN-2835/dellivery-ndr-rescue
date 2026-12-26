import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/db/admin";
import { buildRecoveryTwiml } from "@/lib/voice";
import type { SupportedLanguage } from "@/lib/schemas/ndr";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ jobId: string }> }
) {
  const { jobId } = await context.params;
  const supabase = createSupabaseAdminClient();
  let language: SupportedLanguage = "en";

  if (supabase) {
    const { data } = await supabase
      .from("voice_call_jobs")
      .select("language")
      .eq("id", jobId)
      .maybeSingle();
    if (data?.language) {
      language = data.language as SupportedLanguage;
    }
  }

  const origin = new URL(request.url).origin;
  const xml = buildRecoveryTwiml({
    language,
    gatherUrl: `${origin}/api/voice/gather/${encodeURIComponent(jobId)}`,
  });

  return new NextResponse(xml, {
    status: 200,
    headers: { "Content-Type": "text/xml; charset=utf-8" },
  });
}
