import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/db/admin";
import { requireOpsOperator } from "@/lib/auth/ops-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireOpsOperator();
  if (auth.errorResponse) return auth.errorResponse;

  const supabase = createSupabaseAdminClient()!;
  const [brandsRes, auditRes] = await Promise.all([
    supabase.from("brand_configs").select("*").order("brand_name", { ascending: true }),
    supabase
      .from("brand_config_audit_logs")
      .select("*")
      .order("changed_at", { ascending: false })
      .limit(30),
  ]);

  if (brandsRes.error) {
    return NextResponse.json({ error: brandsRes.error.message }, { status: 500 });
  }

  return NextResponse.json({
    brands: brandsRes.data ?? [],
    auditLogs: auditRes.error ? [] : (auditRes.data ?? []),
  });
}
