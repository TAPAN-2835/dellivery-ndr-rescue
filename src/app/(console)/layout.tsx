import { AppShell } from "@/components/layout/app-shell";
import { getIntegrationStatus } from "@/lib/env";
import { getOpsDashboardMetrics } from "@/lib/db/ops-queries";
import { createSupabaseServerClient } from "@/lib/db/server";

export const dynamic = "force-dynamic";

export default async function ConsoleLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const status = getIntegrationStatus();
  let pendingInterventions = 0;
  let brands: string[] = [];
  let operatorEmail: string | null = null;

  try {
    const [metricsRes, supabase] = await Promise.all([
      getOpsDashboardMetrics(),
      createSupabaseServerClient(),
    ]);
    if (metricsRes.configured && !metricsRes.error) {
      pendingInterventions = metricsRes.data.pendingHumanInterventions;
      brands = metricsRes.data.brandCounts.map((b) => b.brandName);
    }
    if (supabase) {
      const { data } = await supabase.auth.getUser();
      operatorEmail = data.user?.email ?? null;
    }
  } catch {
    // Graceful shell rendering even when auth/DB is unavailable
  }

  return (
    <AppShell
      dbConnected={status.supabaseAdmin}
      tmsConfigured={status.tmsApiKey}
      geminiConfigured={status.gemini}
      pendingInterventions={pendingInterventions}
      brands={brands}
      operatorEmail={operatorEmail}
    >
      {children}
    </AppShell>
  );
}
