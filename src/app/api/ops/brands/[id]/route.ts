import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/db/admin";
import { requireOpsOperator } from "@/lib/auth/ops-auth";
import {
  brandConfigUpdateSchema,
  canEditBrandConfigs,
} from "@/lib/brands/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Admin-only brand configuration update endpoint.
 * Enforces RBAC (admin/lead), Zod validation, no-promise template checks,
 * forced opt_out safety invariant, and writes an immutable audit log entry.
 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireOpsOperator();
  if (auth.errorResponse) return auth.errorResponse;
  const { operator } = auth;

  if (!canEditBrandConfigs(operator.role)) {
    return NextResponse.json(
      { error: "Only admin or lead operators can modify brand configurations." },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = brandConfigUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message ?? "Invalid brand configuration",
        issues: parsed.error.issues,
      },
      { status: 422 }
    );
  }

  const supabase = createSupabaseAdminClient()!;
  const { data: existing, error: fetchErr } = await supabase
    .from("brand_configs")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (fetchErr || !existing) {
    return NextResponse.json(
      { error: fetchErr?.message ?? "Brand config not found" },
      { status: fetchErr ? 500 : 404 }
    );
  }

  // Always enforce mandatory STOP / opt_out action
  const allowedActions = Array.from(
    new Set([...parsed.data.allowed_actions, "opt_out"])
  );
  const disabledActions = parsed.data.disabled_actions.filter(
    (a) => a !== "opt_out"
  );

  const patch = {
    display_name: parsed.data.display_name ?? null,
    tone: parsed.data.tone,
    languages: parsed.data.languages,
    allowed_actions: allowedActions,
    disabled_actions: disabledActions,
    greeting_template: parsed.data.greeting_template ?? null,
    closing_template: parsed.data.closing_template ?? null,
    reminder_template: parsed.data.reminder_template ?? null,
    voice_fallback_enabled: parsed.data.voice_fallback_enabled,
    ops_contact: parsed.data.ops_contact,
    is_active: parsed.data.is_active,
    updated_by: operator.id,
  };

  const { data: updated, error: updErr } = await supabase
    .from("brand_configs")
    .update(patch)
    .eq("id", id)
    .select("*")
    .single();

  if (updErr) {
    return NextResponse.json({ error: updErr.message }, { status: 500 });
  }

  await supabase.from("brand_config_audit_logs").insert({
    brand_config_id: id,
    brand_name: existing.brand_name as string,
    changed_by_ops_user_id: operator.id,
    changed_by_email: operator.email,
    previous_config: existing,
    new_config: updated,
  });

  return NextResponse.json({ brand: updated });
}
