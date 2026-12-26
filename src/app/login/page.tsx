"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AlertCircle, ArrowLeft, Lock } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/db/browser";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { BrandMark } from "@/components/ui/brand-mark";
import { ThemeToggle } from "@/components/theme/theme-provider";

export default function OperatorLoginPage() {
  const router = useRouter();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setError(
        "Supabase public credentials are not configured yet. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local."
      );
      setLoading(false);
      return;
    }

    const { error: signInErr } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });

    if (signInErr) {
      setError(signInErr.message);
      setLoading(false);
      return;
    }

    router.push("/dashboard");
    router.refresh();
  };

  return (
    <div className="min-h-dvh flex items-center justify-center bg-background p-4 relative">
      <div className="absolute right-4 top-4">
        <ThemeToggle />
      </div>

      <Card className="w-full max-w-sm p-7 space-y-5 shadow-sm">
        <div className="flex items-center gap-3">
          <BrandMark size="lg" />
          <div>
            <h1 className="text-base font-semibold tracking-tight text-foreground">
              Operator Sign In
            </h1>
            <p className="text-xs text-muted-foreground">
              Dellivery NDR Rescue Ops Console
            </p>
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-md border border-danger-border bg-danger-soft p-3 text-xs text-danger">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="space-y-1.5">
            <label htmlFor="email" className="text-xs font-medium text-foreground">
              Work email
            </label>
            <Input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="operator@dellivery.example"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="password"
              className="text-xs font-medium text-foreground"
            >
              Password
            </label>
            <Input
              id="password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
            />
          </div>

          <Button type="submit" className="w-full" disabled={loading}>
            <Lock className="h-3.5 w-3.5" />
            {loading ? "Signing in..." : "Sign in"}
          </Button>
        </form>

        <div className="rounded-lg border border-border bg-surface-elevated p-3 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-foreground">Reviewer Demo Access</span>
            <span className="font-mono text-[10px] text-muted-foreground">operator</span>
          </div>
          <p className="font-mono text-[11px] text-muted-foreground leading-relaxed">
            reviewer@dellivery.example
            <br />
            DelliveryOps2026!
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full h-8 text-xs"
            disabled={loading}
            onClick={() => {
              setEmail("reviewer@dellivery.example");
              setPassword("DelliveryOps2026!");
            }}
          >
            Fill Demo Credentials
          </Button>
        </div>

        <div className="border-t border-border pt-3.5 flex items-center justify-between text-xs text-muted-foreground">
          <span>Required for takeover &amp; TMS sync</span>
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
          >
            <ArrowLeft className="h-3 w-3" />
            Console
          </Link>
        </div>
      </Card>
    </div>
  );
}
