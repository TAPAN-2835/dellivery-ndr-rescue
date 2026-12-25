"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  LayoutDashboard,
  LogIn,
  Menu,
  MessageSquareText,
  Package,
  PhoneCall,
  Search,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  UserCircle2,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { BrandLockup, BrandMark } from "@/components/ui/brand-mark";
import { ThemeToggle } from "@/components/theme/theme-provider";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  group: "core" | "recovery" | "admin";
  badgeKey?: "attention";
  exact?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard, group: "core" },
  { href: "/shipments", label: "NDR Shipments", icon: Package, group: "core" },
  { href: "/conversations", label: "Live Conversations", icon: MessageSquareText, group: "core" },
  { href: "/operations", label: "Rescue Operations", icon: ShieldAlert, group: "recovery", badgeKey: "attention" },
  { href: "/voice", label: "Voice Calls", icon: PhoneCall, group: "recovery" },
  { href: "/analytics", label: "Analytics & Savings", icon: BarChart3, group: "recovery" },
  { href: "/settings/brands", label: "Brand Configuration", icon: SlidersHorizontal, group: "admin" },
  { href: "/settings", label: "Settings", icon: Settings, group: "admin", exact: true },
];

const GROUP_LABELS: Record<NavItem["group"], string> = {
  core: "Command",
  recovery: "Recovery",
  admin: "Workspace",
};

interface AppShellProps {
  children: React.ReactNode;
  dbConnected: boolean;
  tmsConfigured: boolean;
  geminiConfigured: boolean;
  pendingInterventions?: number;
  brands?: string[];
  operatorEmail?: string | null;
}

export function AppShell({
  children,
  dbConnected,
  tmsConfigured,
  geminiConfigured,
  pendingInterventions = 0,
  brands = [],
  operatorEmail = null,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [collapsed, setCollapsed] = React.useState(false);
  const [searchValue, setSearchValue] = React.useState("");
  const [selectedBrand, setSelectedBrand] = React.useState("");
  const [datePreset, setDatePreset] = React.useState("all");
  const [notifOpen, setNotifOpen] = React.useState(false);
  const [profileOpen, setProfileOpen] = React.useState(false);
  const notifRef = React.useRef<HTMLDivElement | null>(null);
  const profileRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    try {
      const saved = window.localStorage.getItem("dellivery-sidebar-collapsed");
      if (saved === "1") setCollapsed(true);
    } catch {
      // ignore
    }
  }, []);

  React.useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("dellivery-sidebar-collapsed", next ? "1" : "0");
      } catch {
        // ignore
      }
      return next;
    });
  };

  const isActive = (item: NavItem) => {
    if (item.exact) return pathname === item.href;
    return pathname === item.href || pathname.startsWith(`${item.href}/`);
  };

  const currentLabel =
    NAV_ITEMS.find((item) => isActive(item))?.label ?? "Console";

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchValue.trim();
    if (!q) {
      router.push("/shipments");
      return;
    }
    router.push(`/shipments?search=${encodeURIComponent(q)}`);
  };

  const handleBrandChange = (brand: string) => {
    setSelectedBrand(brand);
    const target = pathname.startsWith("/analytics") ? "/analytics" : "/shipments";
    const qs = new URLSearchParams();
    if (brand) qs.set("brand", brand);
    router.push(qs.toString() ? `${target}?${qs.toString()}` : target);
  };

  const handleDatePreset = (preset: string) => {
    setDatePreset(preset);
    const target = pathname.startsWith("/analytics") ? "/analytics" : "/shipments";
    if (preset === "all") {
      router.push(target);
      return;
    }
    const days = preset === "7d" ? 7 : 30;
    const to = new Date();
    const from = new Date(to.getTime() - days * 86_400_000);
    const qs = new URLSearchParams();
    qs.set("dateFrom", from.toISOString().slice(0, 10));
    qs.set("dateTo", to.toISOString().slice(0, 10));
    if (selectedBrand) qs.set("brand", selectedBrand);
    router.push(`${target}?${qs.toString()}`);
  };

  const renderSidebar = (isMobile = false) => {
    const compact = !isMobile && collapsed;
    const groups: NavItem["group"][] = ["core", "recovery", "admin"];

    return (
      <div className="flex h-full flex-col border-r border-sidebar-border bg-sidebar">
        {/* Brand header */}
        <div
          className={cn(
            "flex h-14 shrink-0 items-center border-b border-sidebar-border",
            compact ? "justify-center px-2" : "justify-between px-4"
          )}
        >
          <Link
            href="/"
            className="flex items-center gap-2.5 min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
          >
            {compact ? <BrandMark size="sm" /> : <BrandLockup size="sm" />}
          </Link>

          {isMobile ? (
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Close navigation menu"
            >
              <X className="h-4 w-4" />
            </button>
          ) : !compact ? (
            <button
              type="button"
              onClick={toggleCollapsed}
              className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>

        {/* Navigation */}
        <nav
          className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5"
          aria-label="Primary navigation"
        >
          {groups.map((group) => {
            const items = NAV_ITEMS.filter((i) => i.group === group);
            return (
              <div key={group} className="space-y-1">
                {!compact && (
                  <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-subtle-foreground">
                    {GROUP_LABELS[group]}
                  </p>
                )}
                {items.map((item) => {
                  const active = isActive(item);
                  const Icon = item.icon;
                  const count =
                    item.badgeKey === "attention" ? pendingInterventions : 0;

                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      title={compact ? item.label : undefined}
                      onClick={() => setMobileOpen(false)}
                      className={cn(
                        "group relative flex items-center rounded-md text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        compact
                          ? "h-9 w-9 justify-center mx-auto"
                          : "gap-2.5 px-2.5 py-2",
                        active
                          ? "text-sidebar-active-foreground"
                          : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                      )}
                    >
                      {active && !isMobile && (
                        <motion.span
                          layoutId="sidebar-active-pill"
                          transition={{ type: "spring", stiffness: 420, damping: 34 }}
                          className="absolute inset-0 rounded-md bg-sidebar-active border border-border/70"
                        />
                      )}
                      {active && isMobile && (
                        <span className="absolute inset-0 rounded-md bg-sidebar-active border border-border/70" />
                      )}
                      <Icon
                        className={cn(
                          "relative z-10 h-4 w-4 shrink-0 transition-colors",
                          active
                            ? "text-primary"
                            : "text-subtle-foreground group-hover:text-foreground"
                        )}
                      />
                      {!compact && (
                        <span className="relative z-10 flex-1 truncate">
                          {item.label}
                        </span>
                      )}
                      {!compact && count > 0 && (
                        <span className="relative z-10 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-accent/15 px-1.5 text-[10px] font-semibold tabular-nums text-accent">
                          {count}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            );
          })}
        </nav>

        {/* System Health Footer */}
        <div className={cn("border-t border-sidebar-border", compact ? "p-2" : "p-3.5 space-y-2.5")}>
          {compact ? (
            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={toggleCollapsed}
                className="flex h-8 w-8 items-center justify-center rounded-md border border-border bg-surface text-muted-foreground hover:text-foreground"
                aria-label="Expand sidebar"
                title="Expand sidebar"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              <Link
                href="/chat"
                title="Open Customer Chat"
                className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            </div>
          ) : (
            <>
              <div className="rounded-md border border-border bg-surface p-2.5 space-y-1.5">
                <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-subtle-foreground">
                  System Status
                </p>
                <StatusRow label="Supabase DB" ok={dbConnected} />
                <StatusRow label="TMS Sandbox" ok={tmsConfigured} />
                <StatusRow label="Gemini AI" ok={geminiConfigured} />
              </div>
              <Link
                href="/chat"
                className="flex items-center justify-between rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-foreground/85 transition-colors hover:bg-surface-elevated hover:text-foreground"
              >
                <span>Customer Chat Portal</span>
                <ExternalLink className="h-3 w-3 text-subtle-foreground" />
              </Link>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen flex bg-background text-foreground">
      {/* Desktop sidebar */}
      <aside
        className={cn(
          "hidden lg:fixed lg:inset-y-0 lg:flex lg:flex-col transition-[width] duration-200 ease-out z-30",
          collapsed ? "lg:w-[60px]" : "lg:w-60"
        )}
      >
        {renderSidebar(false)}
      </aside>

      {/* Mobile slide-over drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="fixed inset-0 bg-black/45 backdrop-blur-[1px]"
              onClick={() => setMobileOpen(false)}
              aria-hidden="true"
            />
            <motion.div
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: "spring", stiffness: 380, damping: 36 }}
              className="relative flex w-64 max-w-[82vw] flex-col shadow-xl"
            >
              {renderSidebar(true)}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Main area */}
      <div
        className={cn(
          "flex flex-1 flex-col min-w-0 transition-[padding] duration-200 ease-out",
          collapsed ? "lg:pl-[60px]" : "lg:pl-60"
        )}
      >
        {/* Top Command Header */}
        <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-surface/95 px-4 backdrop-blur-sm sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            <h1 className="hidden sm:block truncate text-[13px] font-semibold text-foreground pr-2 border-r border-border">
              {currentLabel}
            </h1>

            {/* Workspace / Brand selector */}
            <div className="hidden md:flex items-center gap-1.5">
              <Building2 className="h-3.5 w-3.5 text-subtle-foreground shrink-0" />
              <select
                value={selectedBrand}
                onChange={(e) => handleBrandChange(e.target.value)}
                aria-label="Filter workspace by brand"
                className="h-8 max-w-[160px] rounded-md border border-transparent bg-transparent px-1.5 text-xs font-medium text-foreground/85 hover:bg-muted/60 focus:border-border focus:bg-surface focus:outline-none focus:ring-2 focus:ring-ring/20"
              >
                <option value="">All brands</option>
                {brands.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Global AWB search */}
            <form onSubmit={handleGlobalSearch} className="relative hidden sm:block">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-subtle-foreground" />
              <input
                type="search"
                value={searchValue}
                onChange={(e) => setSearchValue(e.target.value)}
                placeholder="Search AWB..."
                aria-label="Global AWB search"
                className="h-8 w-40 md:w-52 rounded-md border border-border bg-background/80 pl-8 pr-3 text-xs text-foreground placeholder:text-subtle-foreground transition-all focus:w-56 md:focus:w-64 focus:border-primary focus:bg-surface focus:outline-none focus:ring-2 focus:ring-ring/20"
              />
            </form>

            {/* Date preset selector */}
            <div className="hidden xl:flex items-center gap-1 rounded-md border border-border bg-background/70 px-2 h-8">
              <CalendarDays className="h-3.5 w-3.5 text-subtle-foreground" />
              <select
                value={datePreset}
                onChange={(e) => handleDatePreset(e.target.value)}
                aria-label="Date range filter"
                className="bg-transparent text-xs font-medium text-foreground/85 focus:outline-none"
              >
                <option value="all">All dates</option>
                <option value="7d">Last 7 days</option>
                <option value="30d">Last 30 days</option>
              </select>
            </div>

            {/* Notifications popover */}
            <div ref={notifRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((prev) => !prev);
                  setProfileOpen(false);
                }}
                aria-label="Operational notifications"
                className="relative inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-surface text-foreground/80 transition-colors hover:bg-surface-elevated hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Bell className="h-3.5 w-3.5" />
                {pendingInterventions > 0 && (
                  <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-accent" />
                )}
              </button>
              <AnimatePresence>
                {notifOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ duration: 0.14 }}
                    className="absolute right-0 mt-2 w-72 rounded-lg border border-border bg-popover p-3 shadow-lg z-40"
                  >
                    <p className="text-xs font-semibold text-foreground">
                      Attention Queue
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                      {pendingInterventions > 0
                        ? `${pendingInterventions} conversation${pendingInterventions === 1 ? "" : "s"} currently escalated or under human control.`
                        : "No escalated threads awaiting human intervention right now."}
                    </p>
                    <div className="mt-3 flex items-center justify-between border-t border-border pt-2.5">
                      <Link
                        href="/operations"
                        onClick={() => setNotifOpen(false)}
                        className="text-xs font-medium text-primary hover:underline"
                      >
                        Open Rescue Operations →
                      </Link>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <ThemeToggle />

            {/* User profile menu */}
            <div ref={profileRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((prev) => !prev);
                  setNotifOpen(false);
                }}
                aria-label="Operator account menu"
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-surface px-2 text-xs font-medium text-foreground/85 transition-colors hover:bg-surface-elevated hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <UserCircle2 className="h-3.5 w-3.5 text-subtle-foreground" />
                <span className="hidden md:inline max-w-[110px] truncate">
                  {operatorEmail ? operatorEmail.split("@")[0] : "Ops"}
                </span>
              </button>
              <AnimatePresence>
                {profileOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ duration: 0.14 }}
                    className="absolute right-0 mt-2 w-56 rounded-lg border border-border bg-popover p-2 shadow-lg z-40"
                  >
                    <div className="border-b border-border px-2.5 py-2">
                      <p className="text-[11px] font-medium text-muted-foreground">
                        {operatorEmail ? "Signed in as" : "Operator Session"}
                      </p>
                      <p className="truncate text-xs font-semibold text-foreground">
                        {operatorEmail ?? "Not authenticated"}
                      </p>
                    </div>
                    <div className="pt-1.5 space-y-0.5">
                      <Link
                        href="/login"
                        onClick={() => setProfileOpen(false)}
                        className="flex items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-foreground hover:bg-muted"
                      >
                        <LogIn className="h-3.5 w-3.5 text-subtle-foreground" />
                        {operatorEmail ? "Switch account" : "Operator Sign In"}
                      </Link>
                      <Link
                        href="/settings"
                        onClick={() => setProfileOpen(false)}
                        className="flex items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-foreground hover:bg-muted"
                      >
                        <Settings className="h-3.5 w-3.5 text-subtle-foreground" />
                        Settings
                      </Link>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 py-5 sm:px-6 sm:py-6">
          <motion.div
            key={pathname}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          >
            {children}
          </motion.div>
        </main>
      </div>
    </div>
  );
}

function StatusRow({ label, ok }: { label: string; ok: boolean }) {
  return (
    <div className="flex items-center justify-between text-[11px]">
      <span className="text-muted-foreground">{label}</span>
      <span className="inline-flex items-center gap-1.5 font-medium">
        <span
          className={cn(
            "h-1.5 w-1.5 rounded-full",
            ok ? "bg-success" : "bg-warning"
          )}
        />
        <span className={ok ? "text-success" : "text-subtle-foreground"}>
          {ok ? "Live" : "Pending"}
        </span>
      </span>
    </div>
  );
}
