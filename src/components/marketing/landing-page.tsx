"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  MessageSquareText,
  RefreshCw,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { BrandLockup, BrandMark } from "@/components/ui/brand-mark";
import { ThemeToggle, useTheme } from "@/components/theme/theme-provider";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import Magnet from "@/components/reactbits/Magnet";
import SpotlightCard from "@/components/reactbits/SpotlightCard";
import ScrollReveal from "@/components/reactbits/ScrollReveal";
import ScrollExpand from "@/components/reactbits/ScrollExpand";
import ScrollStack, { ScrollStackItem } from "@/components/reactbits/ScrollStack";
import { LandingHeroAtmosphere } from "@/components/reactbits-adapters/landing-hero-atmosphere";
import { LandingMaskedHeadline } from "@/components/reactbits-adapters/landing-masked-headline";
import { LandingMagicBento } from "@/components/reactbits-adapters/landing-magic-bento";
import { LandingPillNav } from "@/components/reactbits-adapters/landing-pill-nav";
import { LandingLenis } from "@/components/marketing/landing-lenis";

const WORKFLOW_STEPS = [
  {
    index: "01",
    title: "Detect",
    subtitle: "Resilient TMS Ingestion",
    description:
      "Webhook or paginated polling reads open NDR events at 30 req/min with exponential backoff, jitter, Retry-After handling, and strict idempotency.",
    detail: "GET /v1/ndr · retries 500/502/503/504",
  },
  {
    index: "02",
    title: "Contact",
    subtitle: "Language-Matched Outreach",
    description:
      "Initiates the right flow for the exact failure reason in English, Hindi Devanagari, Hinglish, or Tamil script — masking phone numbers and stored addresses before every prompt.",
    detail: "EN · हिंदी · Hinglish · தமிழ்",
  },
  {
    index: "03",
    title: "Resolve",
    subtitle: "Deterministic Validation",
    description:
      "Validates IST re-attempt windows, checks 6-digit Indian pincode serviceability directly with the TMS, converts COD to prepaid, or closes safely on refusal or STOP.",
    detail: "Zod · state machine · 1 reminder cap",
  },
  {
    index: "04",
    title: "Update TMS",
    subtitle: "Verified Write-Backs",
    description:
      "Executes controlled tools with stable idempotency keys and read-back verification so lost write responses never trigger duplicate reschedules or false confirmations.",
    detail: "POST /reattempt · /address · /rto",
  },
];

export function LandingPage() {
  const { theme, mounted } = useTheme();
  const isDark = mounted && theme === "dark";

  return (
    <div id="top" className="min-h-screen bg-background text-foreground">
      <LandingLenis />
      {/* Navigation — Proper centered 3-zone header with PillNav */}
      <header className="sticky top-0 z-40 border-b border-border/70 bg-background/85 backdrop-blur-md">
        <div className="mx-auto grid h-16 max-w-7xl grid-cols-[auto_1fr_auto] items-center gap-3 px-4 sm:px-8 lg:grid-cols-[1fr_auto_1fr]">
          <Link
            href="/"
            className="justify-self-start rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <BrandLockup size="sm" />
          </Link>

          <div className="hidden lg:flex justify-self-center items-center">
            <LandingPillNav />
          </div>

          <div className="flex items-center justify-self-end gap-2 shrink-0">
            <ThemeToggle />
            <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
              <Link href="/login">Operator Sign In</Link>
            </Button>
            <Button asChild size="sm">
              <Link href="/dashboard">
                Open Console
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
        </div>
      </header>

      {/* Hero Section — Grainient + Noise + MaskedHeading + Magnet CTA */}
      <section className="relative overflow-hidden border-b border-border min-h-[calc(100dvh-4rem)] flex items-center">
        <LandingHeroAtmosphere />

        <div className="relative z-10 mx-auto w-full max-w-5xl px-5 py-10 sm:px-8 sm:py-14">
          <div className="mx-auto max-w-4xl text-center">
            <div className="mb-6 flex justify-center">
              <Badge variant="outline" className="px-3.5 py-1 text-xs bg-surface/90">
                <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                Forward Deployed Recovery Infrastructure for D2C Logistics
              </Badge>
            </div>

            <LandingMaskedHeadline />

            <p className="mx-auto mt-6 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
              Dellivery NDR Rescue turns failed cash-on-delivery attempts into
              verified re-deliveries through multilingual WhatsApp-style
              conversations, strict pincode validation, idempotent TMS
              write-backs, and instant human takeover.
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3.5">
              <Magnet padding={36} magnetStrength={2.8} maxOffset={9}>
                <Button asChild size="lg" className="h-11 px-6 text-sm">
                  <Link href="/dashboard">
                    Launch Ops Console
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
              </Magnet>
              <Button asChild variant="outline" size="lg" className="h-11 px-6 text-sm bg-surface/90">
                <Link href="/chat">Open Customer Chat</Link>
              </Button>
            </div>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-x-7 gap-y-2 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-primary" />
                PII masked before LLM prompts
              </span>
              <span className="inline-flex items-center gap-1.5">
                <RefreshCw className="h-3.5 w-3.5 text-primary" />
                Idempotent write-backs
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
                STOP opt-out enforced globally
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Product Showcase — ReactBits ScrollExpand wrapping real UI preview */}
      <section className="border-b border-border bg-surface-subtle/50">
        <ScrollExpand
          scrollHint="Scroll to expand interface preview"
          startWidth={82}
          startHeight={76}
          startRadius={20}
          endRadius={0}
          scrollDistance={0.9}
          holdDistance={0.25}
          overlayScrim={0}
          useWindowScroll
        >
          <div className="h-full w-full flex items-center justify-center bg-background p-4 sm:p-8">
            <div className="w-full max-w-5xl rounded-xl border border-border-strong bg-surface shadow-[0_24px_60px_-24px_rgba(25,60,53,0.22)] overflow-hidden">
              <div className="flex items-center justify-between border-b border-border bg-surface-elevated px-4 py-2.5">
                <div className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-border-strong" />
                  <span className="h-2.5 w-2.5 rounded-full bg-border-strong" />
                  <span className="h-2.5 w-2.5 rounded-full bg-border-strong" />
                </div>
                <span className="rounded border border-border bg-surface px-3 py-0.5 font-mono text-[10px] text-muted-foreground">
                  dellivery-ndr-rescue / dashboard
                </span>
                <span className="text-[10px] font-medium uppercase tracking-[0.06em] text-subtle-foreground">
                  Real UI Architecture
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 bg-background">
                <div className="hidden md:flex md:col-span-3 flex-col border-r border-border bg-sidebar p-4 space-y-2">
                  <div className="flex items-center gap-2 pb-3 border-b border-border">
                    <BrandMark size="sm" />
                    <span className="text-xs font-semibold text-foreground">
                      Dellivery Ops
                    </span>
                  </div>
                  {[
                    ["Overview", true],
                    ["NDR Shipments", false],
                    ["Live Conversations", false],
                    ["Rescue Operations", false],
                    ["Voice Calls", false],
                    ["Analytics & Savings", false],
                  ].map(([label, active]) => (
                    <div
                      key={label as string}
                      className={`rounded-md px-2.5 py-1.5 text-[11px] font-medium ${
                        active
                          ? "bg-sidebar-active text-primary border border-border/70"
                          : "text-muted-foreground"
                      }`}
                    >
                      {label as string}
                    </div>
                  ))}
                </div>

                <div className="md:col-span-9 p-5 space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {[
                      ["Dataset", "2,000 NDRs", "Seeded pilot events"],
                      ["COD Failure", "~18%", "Client brief baseline"],
                      ["RTO Cost", "₹150–₹200", "Per unresolved order"],
                      ["Languages", "4 Scripts", "EN · HI · Hinglish · TA"],
                    ].map(([k, v, sub]) => (
                      <div
                        key={k}
                        className="rounded-lg border border-border bg-surface p-3"
                      >
                        <p className="text-[10px] font-medium text-muted-foreground">
                          {k}
                        </p>
                        <p className="mt-1 text-base font-semibold tabular-nums text-foreground">
                          {v}
                        </p>
                        <p className="mt-0.5 text-[9px] text-subtle-foreground">
                          {sub}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
                    <div className="lg:col-span-7 rounded-lg border border-border bg-surface p-4 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[11px] font-semibold text-foreground">
                          Illustrative Flow · Hinglish
                        </span>
                        <Badge variant="success" className="text-[10px]">
                          Verified write-back
                        </Badge>
                      </div>
                      <div className="space-y-2 text-[11px]">
                        <div className="w-[86%] rounded-xl rounded-tl-sm border border-border bg-surface-elevated px-3 py-2 text-foreground">
                          Namaste! Delivery attempt fail hua kyunki phone reachable nahi tha. Kal morning ya afternoon slot chalega?
                        </div>
                        <div className="ml-auto w-[66%] rounded-xl rounded-tr-sm bg-primary px-3 py-2 text-primary-foreground">
                          Kal subah bhej dena, ghar pe rahunga.
                        </div>
                        <div className="w-[86%] rounded-xl rounded-tl-sm border border-border bg-surface-elevated px-3 py-2 text-foreground">
                          Confirm: tomorrow morning slot schedule kar dein? Reply YES to confirm.
                        </div>
                      </div>
                    </div>

                    <div className="lg:col-span-5 rounded-lg border border-border bg-surface p-4 space-y-2">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                        Deterministic Tool Trace
                      </p>
                      {[
                        ["detectLanguage", "hinglish"],
                        ["validateIstDate", "tomorrow (valid)"],
                        ["confirmBeforeWrite", "required"],
                        ["scheduleReattempt", "idempotent key"],
                      ].map(([fn, val]) => (
                        <div
                          key={fn}
                          className="flex items-center justify-between rounded border border-border bg-surface-elevated px-2.5 py-1.5 font-mono text-[10px]"
                        >
                          <span className="text-foreground">{fn}</span>
                          <span className="text-primary">{val}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </ScrollExpand>
      </section>

      {/* Problem Section — ScrollReveal + SpotlightCard */}
      <section id="problem" className="border-b border-border bg-surface">
        <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8 sm:py-24">
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-end">
            <div className="lg:col-span-7">
              <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-accent">
                The Operational Reality
              </p>
              <ScrollReveal
                enableBlur
                baseOpacity={0.2}
                blurStrength={4}
                containerClassName="mt-3 font-serif text-3xl leading-[1.12] tracking-[-0.015em] text-foreground sm:text-5xl"
              >
                Manual NDR calling breaks down at D2C shipping scale.
              </ScrollReveal>
            </div>
            <p className="lg:col-span-5 text-sm leading-relaxed text-muted-foreground">
              When a first-attempt Cash-on-Delivery order fails, every hour of
              delay increases the chance it returns to origin — eroding brand
              margins and tying up operations teams in repetitive phone calls.
            </p>
          </div>

          <div className="mt-12 grid grid-cols-1 gap-4 md:grid-cols-3">
            {[
              {
                stat: "~18%",
                label: "COD first-attempt failure rate",
                note: "Driven by unreachable buyers, incomplete addresses, future-date requests, refusals, or COD cash not ready.",
              },
              {
                stat: "₹150–₹200",
                label: "Cost per Return-to-Origin (RTO)",
                note: "Direct logistics drag absorbed by brands on every unresolved failed delivery across forward and reverse legs.",
              },
              {
                stat: "2,000+",
                label: "D2C brands shipping on Dellivery",
                note: "Each with distinct tone, language expectations, and allowed recovery actions across India.",
              },
            ].map((item) => (
              <SpotlightCard
                key={item.stat}
                theme={isDark ? "dark" : "light"}
                spotlightColor={isDark ? "#8BAE9B" : "#193C35"}
                intensity={isDark ? 0.16 : 0.08}
                borderGlow={0.3}
                className="rounded-xl border border-border bg-background p-6"
              >
                <p className="font-serif text-4xl tracking-tight tabular-nums text-primary">
                  {item.stat}
                </p>
                <p className="mt-2 text-sm font-semibold text-foreground">
                  {item.label}
                </p>
                <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
                  {item.note}
                </p>
              </SpotlightCard>
            ))}
          </div>
        </div>
      </section>

      {/* Workflow Section — ReactBits ScrollStack (Detect -> Contact -> Resolve -> Update TMS) */}
      <section id="workflow" className="border-b border-border bg-background">
        <div className="mx-auto max-w-6xl px-5 pt-20 pb-10 sm:px-8 sm:pt-24">
          <div className="max-w-2xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-primary">
              Four-Stage Rescue Story
            </p>
            <ScrollReveal
              enableBlur={false}
              baseOpacity={0.25}
              containerClassName="mt-3 font-serif text-3xl leading-[1.12] tracking-[-0.015em] text-foreground sm:text-5xl"
            >
              Detect. Contact. Resolve. Update TMS.
            </ScrollReveal>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              The LLM extracts structured intent — it never writes directly to
              the transport system. Every action passes deterministic validation,
              brand policy checks, and idempotent verification.
            </p>
          </div>
        </div>

        <div className="mx-auto max-w-4xl px-5 pb-20 sm:px-8">
          <ScrollStack
            useWindowScroll
            smoothScroll={false}
            itemDistance={64}
            itemStackDistance={22}
            stackPosition="16%"
            itemScale={0.03}
            baseScale={0.9}
            dimAmount={0.08}
            holdDistance={160}
          >
            {WORKFLOW_STEPS.map((step) => (
              <ScrollStackItem
                key={step.index}
                itemClassName="rounded-xl border border-border-strong bg-surface p-7 sm:p-9 shadow-[0_12px_36px_-18px_rgba(25,60,53,0.2)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-border bg-primary-soft font-mono text-xs font-semibold text-primary">
                    {step.index}
                  </span>
                  <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-muted-foreground">
                    {step.subtitle}
                  </span>
                </div>
                <h3 className="mt-5 font-serif text-3xl text-foreground sm:text-4xl">
                  {step.title}
                </h3>
                <p className="mt-3 text-sm leading-relaxed text-muted-foreground max-w-2xl">
                  {step.description}
                </p>
                <p className="mt-6 border-t border-border pt-3.5 font-mono text-xs text-primary">
                  {step.detail}
                </p>
              </ScrollStackItem>
            ))}
          </ScrollStack>
        </div>
      </section>

      {/* Feature Storytelling — ReactBits MagicBento */}
      <section id="capabilities" className="border-b border-border bg-surface">
        <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8 sm:py-24 space-y-12">
          <div className="max-w-2xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-accent">
              Production Guardrails
            </p>
            <ScrollReveal
              enableBlur={false}
              baseOpacity={0.25}
              containerClassName="mt-3 font-serif text-3xl leading-[1.12] tracking-[-0.015em] text-foreground sm:text-5xl"
            >
              Built for messy real-world logistics — not demo scripts.
            </ScrollReveal>
          </div>

          <LandingMagicBento />
        </div>
      </section>

      {/* Financial Impact — SpotlightCards */}
      <section id="impact" className="border-b border-border bg-background">
        <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8 sm:py-24">
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-6 space-y-4">
              <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-primary">
                Transparent Unit Economics
              </p>
              <h2 className="font-serif text-3xl leading-[1.12] tracking-[-0.015em] text-foreground sm:text-5xl">
                Every rescued shipment is verified, priced, and auditable.
              </h2>
              <p className="text-sm leading-relaxed text-muted-foreground">
                The analytics console counts a rescue only after a verified TMS
                write-back succeeds — never on optimistic LLM text. Track AI
                token cost per rescued order alongside configurable RTO-avoidance
                estimates and export PII-safe CSV reports.
              </p>
              <div className="pt-2 flex flex-wrap gap-3">
                <Magnet padding={28} magnetStrength={3} maxOffset={8}>
                  <Button asChild size="sm">
                    <Link href="/analytics">
                      <Wallet className="h-3.5 w-3.5" />
                      Explore Analytics
                    </Link>
                  </Button>
                </Magnet>
                <Button asChild variant="outline" size="sm">
                  <Link href="/conversations">
                    <MessageSquareText className="h-3.5 w-3.5" />
                    Open Inbox
                  </Link>
                </Button>
              </div>
            </div>

            <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {[
                {
                  title: "Zero Double Reschedules",
                  body: "Stable idempotency keys and read-back verification handle lost TMS write responses safely.",
                },
                {
                  title: "No False Promises",
                  body: "Deterministic output filter blocks refund, discount, or free-delivery commitments.",
                },
                {
                  title: "Brand-Aware Policies",
                  body: "Customize tone, languages, and allowed actions per D2C tenant with admin RBAC & audit logs.",
                },
                {
                  title: "PII Protection Built In",
                  body: "Phone numbers and stored addresses are masked before Gemini prompts, logs, and CSV exports.",
                },
              ].map((card) => (
                <SpotlightCard
                  key={card.title}
                  theme={isDark ? "dark" : "light"}
                  spotlightColor={isDark ? "#D09570" : "#C47A55"}
                  intensity={isDark ? 0.14 : 0.08}
                  className="rounded-xl border border-border bg-surface p-5"
                >
                  <CheckCircle2 className="h-4 w-4 text-success" />
                  <h3 className="mt-3 text-sm font-semibold text-foreground">
                    {card.title}
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                    {card.body}
                  </p>
                </SpotlightCard>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="bg-primary text-primary-foreground">
        <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20 flex flex-col items-start justify-between gap-6 md:flex-row md:items-center">
          <div className="max-w-xl">
            <h2 className="font-serif text-3xl leading-[1.1] sm:text-4xl">
              Inspect the live operations console.
            </h2>
            <p className="mt-2.5 text-sm opacity-80 leading-relaxed">
              Review persisted NDR shipments, run multilingual rescue
              conversations, configure brand policies, and audit every TMS
              write-back in real time.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 shrink-0">
            <Magnet padding={30} magnetStrength={2.8} maxOffset={9}>
              <Button asChild variant="accent" size="lg">
                <Link href="/dashboard">
                  Open Ops Console
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
            </Magnet>
            <Button
              asChild
              variant="outline"
              size="lg"
              className="border-white/25 bg-transparent text-primary-foreground hover:bg-white/10"
            >
              <Link href="/login">Operator Sign In</Link>
            </Button>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-border bg-surface">
        <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between text-xs text-muted-foreground">
          <div className="flex items-center gap-3">
            <BrandLockup size="sm" />
            <span className="hidden sm:inline text-subtle-foreground">
              · Forward Deployed Engineering Platform
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <Link href="/dashboard" className="hover:text-foreground transition-colors">
              Console
            </Link>
            <Link href="/shipments" className="hover:text-foreground transition-colors">
              Shipments
            </Link>
            <Link href="/analytics" className="hover:text-foreground transition-colors">
              Analytics
            </Link>
            <Link href="/chat" className="hover:text-foreground transition-colors">
              Customer Chat
            </Link>
            <Link href="/settings" className="hover:text-foreground transition-colors">
              Settings
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
