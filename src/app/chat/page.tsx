import Link from "next/link";
import { ArrowLeft, Search } from "lucide-react";
import { redirect } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BrandMark } from "@/components/ui/brand-mark";
import { ThemeToggle } from "@/components/theme/theme-provider";

export const dynamic = "force-dynamic";

export default async function ChatIndexPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string }>;
}) {
  const sp = await searchParams;
  if (sp.id?.trim()) {
    redirect(`/chat/${encodeURIComponent(sp.id.trim())}`);
  }

  return (
    <div className="min-h-dvh flex flex-col items-center justify-center bg-background p-4 relative">
      <div className="absolute right-4 top-4">
        <ThemeToggle />
      </div>

      <Card className="w-full max-w-md p-7 space-y-5 shadow-sm">
        <div className="flex items-center gap-3">
          <BrandMark size="lg" />
          <div>
            <h1 className="text-base font-semibold tracking-tight text-foreground">
              Dellivery Customer Chat
            </h1>
            <p className="text-xs text-muted-foreground">
              Open an active NDR rescue conversation by ID
            </p>
          </div>
        </div>

        <form method="GET" action="/chat" className="space-y-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-subtle-foreground" />
            <Input
              name="id"
              required
              placeholder="Paste conversation ID (UUID)"
              className="pl-9 font-mono text-xs"
            />
          </div>
          <Button type="submit" className="w-full">
            Open conversation
          </Button>
        </form>

        <div className="border-t border-border pt-4 flex items-center justify-between text-xs text-muted-foreground">
          <span>Powered by live AI orchestrator</span>
          <Link
            href="/conversations"
            className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
          >
            <ArrowLeft className="h-3 w-3" />
            Ops Console
          </Link>
        </div>
      </Card>
    </div>
  );
}
