import Link from "next/link";
import { CheckCircle2, CircleDashed, SlidersHorizontal, Terminal } from "lucide-react";
import { getIntegrationStatus } from "@/lib/env";
import { listBrandConfigs } from "@/lib/db/queries";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/primitives";
import { ErrorBanner } from "@/components/shared/state-views";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const status = getIntegrationStatus();
  const brandResult = await listBrandConfigs();

  const checks = [
    {
      name: "Supabase Public Client",
      detail: "NEXT_PUBLIC_SUPABASE_URL & NEXT_PUBLIC_SUPABASE_ANON_KEY",
      ok: status.supabasePublic,
    },
    {
      name: "Supabase Server Admin Client",
      detail: "SUPABASE_SERVICE_ROLE_KEY (server-only)",
      ok: status.supabaseAdmin,
    },
    {
      name: "Gemini API",
      detail: `GEMINI_API_KEY (model: ${status.geminiModel})`,
      ok: status.gemini,
    },
    {
      name: "Dellivery TMS Sandbox",
      detail: `TMS_API_KEY · ${status.tmsBaseUrl}`,
      ok: status.tmsApiKey,
    },
    {
      name: "Eval Endpoints",
      detail: "ENABLE_EVAL_ENDPOINTS",
      ok: status.evalEndpointsEnabled,
    },
    {
      name: "Encryption Key (Phone Hash / Key Ref)",
      detail: "APP_ENCRYPTION_KEY",
      ok: status.encryptionKey,
    },
    {
      name: "Twilio Voice Fallback (Bonus 3)",
      detail: "TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER",
      ok: status.twilioConfigured,
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          Workspace Governance
        </p>
        <h2 className="mt-0.5 text-xl font-semibold tracking-tight text-foreground">
          Settings &amp; Environment
        </h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Read-only integration health and per-brand policy defaults. Secret values
          are never exposed to the browser.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Environment Configuration Status</CardTitle>
          <CardDescription>
            Copy .env.example to .env.local and fill in missing keys.
          </CardDescription>
        </CardHeader>
        <CardContent className="divide-y divide-border/70">
          {checks.map((c) => (
            <div
              key={c.name}
              className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">{c.name}</p>
                <p className="truncate font-mono text-[11px] text-muted-foreground">
                  {c.detail}
                </p>
              </div>
              <Badge variant={c.ok ? "success" : "warning"}>
                {c.ok ? (
                  <CheckCircle2 className="h-3 w-3" />
                ) : (
                  <CircleDashed className="h-3 w-3" />
                )}
                {c.ok ? "Configured" : "Not set"}
              </Badge>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-muted-foreground" />
            Database Setup Commands
          </CardTitle>
          <CardDescription>
            Run against your Supabase PostgreSQL project to initialize tables and
            import the 2,000 NDR events.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <pre className="overflow-x-auto rounded-md border border-border bg-[#111A17] p-4 font-mono text-xs leading-relaxed text-[#E8ECE6]">
{`# 1. Apply schema migrations in Supabase SQL Editor or CLI
supabase db push  # applies 0001..0003 migrations

# 2. Dry-run dataset validation (no DB writes)
npm run import:ndr -- --dry-run

# 3. Import all 2,000 NDR events (repeatable / idempotent)
npm run import:ndr`}
          </pre>
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div>
            <CardTitle>Brand Configurations</CardTitle>
            <CardDescription>
              Per-brand tone, languages, and strict no-promise guardrails stored in{" "}
              <code className="font-mono text-[11px]">brand_configs</code>.
            </CardDescription>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link href="/settings/brands">
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Manage Brands
            </Link>
          </Button>
        </CardHeader>

        {brandResult.error && (
          <CardContent>
            <ErrorBanner message={brandResult.error} />
          </CardContent>
        )}

        {brandResult.configured && brandResult.data.length > 0 ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Brand</TableHead>
                <TableHead>Tone</TableHead>
                <TableHead>Languages</TableHead>
                <TableHead>Allowed Actions</TableHead>
                <TableHead>Reminders</TableHead>
                <TableHead>Promises</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {brandResult.data.map((b) => (
                <TableRow key={b.id}>
                  <TableCell className="font-medium text-foreground">
                    {b.brand_name}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{b.tone}</Badge>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {b.languages.join(", ")}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {Array.isArray(b.allowed_actions)
                      ? b.allowed_actions.join(", ")
                      : "—"}
                  </TableCell>
                  <TableCell className="text-xs tabular-nums">
                    Max {b.max_reminders}
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary">Blocked</Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <CardContent>
            <p className="text-xs text-muted-foreground">
              {brandResult.configured
                ? "No brand configs found. Run supabase/migrations/0001_initial_schema.sql to seed the 10 pilot brands."
                : "Connect Supabase to view persisted brand policies."}
            </p>
          </CardContent>
        )}
      </Card>
    </div>
  );
}
