import { createSupabaseAdminClient } from "@/lib/db/admin";
import {
  normalizeBrandPolicy,
  type BrandPolicy,
  type BrandTone,
} from "./config";

/**
 * Loads a brand policy from public.brand_configs using strictly the trusted
 * TMS shipment.brand name. Returns null when Supabase is unconfigured or the
 * brand has no row (orchestrator safely falls back to DEFAULT_BRAND_POLICY).
 */
export async function loadBrandPolicyFromSupabase(
  trustedBrandName: string
): Promise<BrandPolicy | null> {
  const supabase = createSupabaseAdminClient();
  if (!supabase || !trustedBrandName.trim()) return null;

  const { data, error } = await supabase
    .from("brand_configs")
    .select("*")
    .eq("brand_name", trustedBrandName.trim())
    .maybeSingle();

  if (error || !data) return null;

  return normalizeBrandPolicy({
    brand_name: data.brand_name as string,
    display_name: (data.display_name ?? null) as string | null,
    tone: data.tone as BrandTone,
    languages: (data.languages ?? []) as string[],
    allowed_actions: (data.allowed_actions ?? []) as string[],
    disabled_actions: (data.disabled_actions ?? []) as string[],
    greeting_template: (data.greeting_template ?? null) as string | null,
    closing_template: (data.closing_template ?? null) as string | null,
    reminder_template: (data.reminder_template ?? null) as string | null,
    voice_fallback_enabled: Boolean(data.voice_fallback_enabled),
    ops_contact: (data.ops_contact ?? null) as string | null,
    is_active: data.is_active !== false,
  });
}
