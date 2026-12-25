import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { createSupabaseAdminClient } from "@/lib/db/admin";
import { listBrandConfigs } from "@/lib/db/queries";
import { Button } from "@/components/ui/button";
import {
  EmptyState,
  ErrorBanner,
  SetupRequiredBanner,
} from "@/components/shared/state-views";
import {
  BrandSettingsEditor,
  type BrandAuditLogRow,
  type EditableBrandRow,
} from "@/components/ops/brand-settings-editor";

export const dynamic = "force-dynamic";

export default async function BrandSettingsPage() {
  const brandRes = await listBrandConfigs();
  const supabase = createSupabaseAdminClient();
  let auditLogs: BrandAuditLogRow[] = [];

  if (supabase) {
    const { data } = await supabase
      .from("brand_config_audit_logs")
      .select("id,brand_name,changed_by_email,changed_at")
      .order("changed_at", { ascending: false })
      .limit(20);
    auditLogs = (data ?? []) as BrandAuditLogRow[];
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <Button asChild variant="outline" size="icon" className="h-8 w-8">
          <Link href="/settings" aria-label="Back to settings">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            Per-Tenant Policy
          </p>
          <h2 className="text-xl font-semibold tracking-tight text-foreground">
            Brand Configuration
          </h2>
          <p className="text-xs text-muted-foreground">
            Customize tone, languages, allowed recovery actions, and voice fallback per D2C brand.
          </p>
        </div>
      </div>

      {!brandRes.configured && <SetupRequiredBanner missing="database" />}
      {brandRes.error && <ErrorBanner message={brandRes.error} />}

      {brandRes.configured && brandRes.data.length > 0 ? (
        <BrandSettingsEditor
          initialBrands={brandRes.data as unknown as EditableBrandRow[]}
          initialAuditLogs={auditLogs}
        />
      ) : (
        <EmptyState
          title={brandRes.configured ? "No brand configs seeded" : "Brand settings unavailable"}
          description="Apply migrations 0001_initial_schema.sql and 0003_brand_configs_extended.sql to manage brand configurations."
        />
      )}
    </div>
  );
}
