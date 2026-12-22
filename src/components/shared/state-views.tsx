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
      <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-4 text-sm text-amber-900">
        <div className="flex items-start gap-3">
          <Database className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div className="space-y-1.5 min-w-0">
            <p className="font-medium">Supabase database not configured</p>
            <p className="text-xs leading-relaxed text-amber-800">
              No mock metrics or placeholder shipments are shown. Add{" "}
              <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-[11px]">
                NEXT_PUBLIC_SUPABASE_URL
              </code>
              ,{" "}
              <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-[11px]">
                NEXT_PUBLIC_SUPABASE_ANON_KEY
              </code>
              , and{" "}
              <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-[11px]">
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
      className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900"
    >
      <div className="flex items-start gap-3">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
        <div className="space-y-1">
          <p className="font-medium">Unable to load live data</p>
          <p className="text-xs text-red-700 font-mono break-all">{message}</p>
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
      <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-500">
        {icon ?? <Inbox className="h-5 w-5" />}
      </div>
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-500">
        {description}
      </p>
      {action && <div className="mt-4">{action}</div>}
    </Card>
  );
}
