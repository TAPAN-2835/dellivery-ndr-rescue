"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  LayoutDashboard,
  Package,
  MessageSquareText,
  Settings,
  Menu,
  X,
  Truck,
  Database,
  ExternalLink,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/shipments", label: "Shipments", icon: Package },
  { href: "/conversations", label: "Conversations", icon: MessageSquareText },
  { href: "/settings", label: "Settings", icon: Settings },
];

interface AppShellProps {
  children: React.ReactNode;
  dbConnected: boolean;
  tmsConfigured: boolean;
  geminiConfigured: boolean;
}

export function AppShell({
  children,
  dbConnected,
  tmsConfigured,
  geminiConfigured,
}: AppShellProps) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = React.useState(false);

  const currentLabel =
    NAV_ITEMS.find((item) => pathname.startsWith(item.href))?.label ??
    "Console";

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white border-r border-slate-200">
      <div className="flex h-14 items-center gap-2.5 border-b border-slate-200 px-5">
        <div className="flex h-7 w-7 items-center justify-center rounded-md bg-blue-600 text-white">
          <Truck className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold tracking-tight text-slate-900">
            Dellivery
          </p>
          <p className="truncate text-[11px] font-medium text-slate-500">
            NDR Rescue
          </p>
        </div>
      </div>

      <nav className="flex-1 space-y-1 p-3" aria-label="Primary navigation">
        {NAV_ITEMS.map((item) => {
          const active =
            pathname === item.href || pathname.startsWith(`${item.href}/`);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={cn(
                "flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                active
                  ? "bg-blue-50 text-blue-700"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              )}
            >
              <Icon
                className={cn(
                  "h-4 w-4 shrink-0",
                  active ? "text-blue-600" : "text-slate-400"
                )}
              />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-slate-200 p-4 space-y-2.5">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Integrations
        </p>
        <div className="space-y-1.5 text-xs">
          <StatusRow label="Supabase DB" ok={dbConnected} />
          <StatusRow label="TMS API Key" ok={tmsConfigured} />
          <StatusRow label="Gemini AI" ok={geminiConfigured} />
        </div>
        <Link
          href="/chat"
          className="mt-3 flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
        >
          <span>Customer Chat</span>
          <ExternalLink className="h-3 w-3 text-slate-400" />
        </Link>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50">
      {/* Desktop sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:flex lg:w-60 lg:flex-col">
        {sidebarContent}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <div className="relative flex w-64 max-w-[80vw] flex-col">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-3.5 rounded-md p-1 text-slate-500 hover:bg-slate-100"
              aria-label="Close navigation menu"
            >
              <X className="h-5 w-5" />
            </button>
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main area */}
      <div className="flex flex-1 flex-col lg:pl-60 min-w-0">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="truncate text-sm font-semibold text-slate-900">
              {currentLabel}
            </h1>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <Badge variant={dbConnected ? "emerald" : "amber"}>
              <Database className="h-3 w-3" />
              {dbConnected ? "DB Configured" : "DB Not Connected"}
            </Badge>
            <div className="hidden sm:flex items-center gap-2 border-l border-slate-200 pl-2.5 text-xs text-slate-500">
              <span>Ops Console</span>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}

function StatusRow({ label, ok }: { label: string; ok: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-slate-600">{label}</span>
      <span className="inline-flex items-center gap-1.5 font-medium">
        <span
          className={cn(
            "h-1.5 w-1.5 rounded-full",
            ok ? "bg-emerald-500" : "bg-amber-400"
          )}
        />
        <span className={ok ? "text-emerald-700" : "text-slate-500"}>
          {ok ? "Configured" : "Pending"}
        </span>
      </span>
    </div>
  );
}
