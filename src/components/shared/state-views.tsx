import * as React from "react";
import Link from "next/link";
import { AlertCircle, Database, Inbox } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export function SetupRequiredBanner({
  missing,
}: {
  missing: "database" | "error";
  errorMessage?: string | null;
}) {
  if (missing === "database") {
    return (
      <div className="rounded-lg border border-warning-border bg-warning-soft/70 p-4 text-sm text-foreground">
        <div className="flex items-start gap-3">
          <Database className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
          <div className="space-y-1.5 min-w-0">
            <p className="font-semibold text-foreground">
              Supabase database not configured
            </p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              No mock metrics or placeholder shipments are shown. Add{" "}
              <code className="rounded border border-warning-border bg-surface px-1 py-0.5 font-mono text-[11px] text-foreground">
                NEXT_PUBLIC_SUPABASE_URL
              </code>
              ,{" "}
              <code className="rounded border border-warning-border bg-surface px-1 py-0.5 font-mono text-[11px] text-foreground">
                NEXT_PUBLIC_SUPABASE_ANON_KEY
              </code>
              , and{" "}
              <code className="rounded border border-warning-border bg-surface px-1 py-0.5 font-mono text-[11px] text-foreground">
                SUPABASE_SERVICE_ROLE_KEY
              </code>{" "}
              to <code className="font-mono text-[11px]">.env.local</code>, apply{" "}
              <code className="font-mono text-[11px]">
                supabase/migrations/0001_initial_schema.sql
              </code>
              , then run{" "}
              <code className="font-mono text-[11px]">npm run import:ndr</code>.
            </p>
            <div className="pt-1">
              <Button asChild variant="outline" size="sm">
                <Link href="/settings">View setup status</Link>
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return null;
}

export function ErrorBanner({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="rounded-lg border border-danger-border bg-danger-soft/80 p-4 text-sm text-foreground"
    >
      <div className="flex items-start gap-3">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
        <div className="space-y-1">
          <p className="font-semibold text-danger">Unable to load live data</p>
          <p className="text-xs text-muted-foreground font-mono break-all">
            {message}
          </p>
        </div>
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
}) {
  return (
    <Card className="flex flex-col items-center justify-center p-10 text-center">
      <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full border border-border bg-surface-elevated text-muted-foreground">
        {icon ?? <Inbox className="h-5 w-5" />}
      </div>
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      <p className="mt-1 max-w-md text-xs leading-relaxed text-muted-foreground">
        {description}
      </p>
      {action && <div className="mt-4">{action}</div>}
    </Card>
  );
}
