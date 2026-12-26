import { NextResponse } from "next/server";
import { requireOpsOperator } from "@/lib/auth/ops-auth";
import { getAdvancedAnalytics } from "@/lib/db/analytics-queries";
import { generateAnalyticsCsv } from "@/lib/analytics/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Auth-protected, PII-masked CSV export for NDR analytics & rescue-cost reports.
 */
export async function GET(request: Request) {
  const auth = await requireOpsOperator();
  if (auth.errorResponse) return auth.errorResponse;

  const { searchParams } = new URL(request.url);
  const rawType = searchParams.get("type") ?? "outcomes";
  const type =
    rawType === "recovery" || rawType === "brands" || rawType === "costs"
      ? rawType
      : "outcomes";

  const rtoCostRaw = Number(searchParams.get("rtoCost"));
  const voiceCostRaw = Number(searchParams.get("voiceCost"));

  const res = await getAdvancedAnalytics({
    dateFrom: searchParams.get("dateFrom") || undefined,
    dateTo: searchParams.get("dateTo") || undefined,
    brand: searchParams.get("brand") || undefined,
    reason: searchParams.get("reason") || undefined,
    language: searchParams.get("language") || undefined,
    action: searchParams.get("action") || undefined,
    handler:
      searchParams.get("handler") === "ai" ||
      searchParams.get("handler") === "human"
        ? (searchParams.get("handler") as "ai" | "human")
        : "all",
    estimatedRtoCostInr: Number.isFinite(rtoCostRaw) && rtoCostRaw > 0 ? rtoCostRaw : undefined,
    estimatedVoiceCallCostInr:
      Number.isFinite(voiceCostRaw) && voiceCostRaw >= 0 ? voiceCostRaw : undefined,
  });

  if (!res.configured) {
    return NextResponse.json(
      { error: "Supabase credentials are not configured" },
      { status: 503 }
    );
  }
  if (res.error) {
    return NextResponse.json({ error: res.error }, { status: 500 });
  }

  const csv = generateAnalyticsCsv(res.data.summary, type);
  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="dellivery-ndr-${type}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
