import Link from "next/link";
import { ArrowLeft, ArrowRight, MessageSquareText, Search } from "lucide-react";
import { redirect } from "next/navigation";
import { createSupabaseAdminClient } from "@/lib/db/admin";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BrandMark } from "@/components/ui/brand-mark";
import { ThemeToggle } from "@/components/theme/theme-provider";
import { formatDateTimeIst, humanizeLanguage, humanizeReasonCode } from "@/lib/utils";

export const dynamic = "force-dynamic";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function ChatIndexPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string; q?: string }>;
}) {
  const sp = await searchParams;
  const rawQuery = (sp.id ?? sp.q ?? "").trim();
  const supabase = createSupabaseAdminClient();
  let lookupError: string | null = null;

  if (rawQuery) {
    if (UUID_RE.test(rawQuery)) {
      redirect(`/chat/${encodeURIComponent(rawQuery)}`);
    }
    if (supabase) {
      const { data: byAwb } = await supabase
        .from("conversations")
        .select("id")
        .ilike("awb", rawQuery)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (byAwb?.id) {
        redirect(`/chat/${encodeURIComponent(byAwb.id as string)}`);
      }
      lookupError = `No active conversation found for "${rawQuery}". Pick one below or start one from NDR Shipments.`;
    } else {
      redirect(`/chat/${encodeURIComponent(rawQuery)}`);
    }
  }

  let recentThreads: Array<{
    id: string;
    awb: string;
    state: string;
    language: string;
    outcome: string | null;
    updatedAt: string;
    brandName: string;
    reasonCode: string;
  }> = [];

  if (supabase) {
    const { data: convs } = await supabase
      .from("conversations")
      .select("id,awb,state,language,outcome,updated_at")
      .order("updated_at", { ascending: false })
      .limit(8);

    const rows = convs ?? [];
    const awbs = Array.from(new Set(rows.map((r) => r.awb as string)));
    const shipMap = new Map<string, { brand_name: string; reason_code: string }>();

    if (awbs.length > 0) {
      const { data: ships } = await supabase
        .from("shipments")
        .select("awb,brand_name,reason_code")
        .in("awb", awbs);
      for (const s of ships ?? []) {
        shipMap.set(s.awb as string, {
          brand_name: s.brand_name as string,
          reason_code: s.reason_code as string,
        });
      }
    }

    recentThreads = rows.map((r) => {
      const ship = shipMap.get(r.awb as string);
      return {
        id: r.id as string,
        awb: r.awb as string,
        state: r.state as string,
        language: r.language as string,
        outcome: (r.outcome ?? null) as string | null,
        updatedAt: r.updated_at as string,
        brandName: ship?.brand_name ?? "Dellivery Order",
        reasonCode: ship?.reason_code ?? "CUSTOMER_NOT_REACHABLE",
      };
    });
  }

  return (
    <div className="min-h-dvh flex flex-col items-center justify-center bg-background p-4 sm:p-6 relative">
      <div className="absolute left-4 top-4">
        <Button asChild variant="outline" size="sm" className="h-8 gap-1.5 text-xs">
          <Link href="/dashboard">
            <ArrowLeft className="h-3.5 w-3.5" />
            Dashboard
          </Link>
        </Button>
      </div>
      <div className="absolute right-4 top-4">
        <ThemeToggle />
      </div>

      <div className="w-full max-w-lg space-y-4">
        <Card className="p-6 sm:p-7 space-y-5 shadow-sm">
          <div className="flex items-center gap-3">
            <BrandMark size="lg" />
            <div>
              <h1 className="font-display text-lg font-semibold tracking-tight text-foreground">
                Dellivery Customer Chat
              </h1>
              <p className="text-xs text-muted-foreground">
                Open a live conversation by AWB number, UUID, or pick an active thread below
              </p>
            </div>
          </div>

          <form method="GET" action="/chat" className="space-y-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-subtle-foreground" />
              <Input
                name="id"
                required
                defaultValue={rawQuery}
                placeholder="Enter AWB (e.g. DLV9222100000) or Conversation UUID"
                className="pl-9 font-mono text-xs"
              />
            </div>
            {lookupError && (
              <p className="text-[11px] text-danger">{lookupError}</p>
            )}
            <Button type="submit" className="w-full">
              Open conversation
            </Button>
          </form>

          <div className="border-t border-border pt-4 flex items-center justify-between text-xs text-muted-foreground">
            <span>Multilingual AI · EN / HI / Hinglish / TA</span>
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
            >
              <ArrowLeft className="h-3 w-3" />
              Dashboard
            </Link>
          </div>
        </Card>

        {recentThreads.length > 0 && (
          <Card className="p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MessageSquareText className="h-4 w-4 text-primary" />
                <h2 className="text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                  Active Conversations ({recentThreads.length})
                </h2>
              </div>
              <span className="text-[10px] text-subtle-foreground">Click to open</span>
            </div>

            <div className="divide-y divide-border/70">
              {recentThreads.map((t) => (
                <Link
                  key={t.id}
                  href={`/chat/${encodeURIComponent(t.id)}`}
                  className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0 group"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-foreground group-hover:text-primary">
                        {t.awb}
                      </span>
                      <Badge
                        variant={
                          t.state === "RESOLVED"
                            ? "success"
                            : t.state === "OPTED_OUT"
                              ? "danger"
                              : "info"
                        }
                        className="text-[10px] py-0 px-1.5"
                      >
                        {t.outcome ? t.outcome.replaceAll("_", " ") : t.state.replaceAll("_", " ")}
                      </Badge>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                      {t.brandName} · {humanizeReasonCode(t.reasonCode)} ·{" "}
                      {humanizeLanguage(t.language)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-[10px] text-subtle-foreground tabular-nums">
                    <span className="hidden sm:inline">{formatDateTimeIst(t.updatedAt)}</span>
                    <ArrowRight className="h-3.5 w-3.5 text-subtle-foreground group-hover:text-primary group-hover:translate-x-0.5 transition-all" />
                  </div>
                </Link>
              ))}
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
