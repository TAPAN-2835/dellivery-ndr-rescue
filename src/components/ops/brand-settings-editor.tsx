"use client";

import * as React from "react";
import { CheckCircle2, Eye, Loader2, Save, ShieldCheck } from "lucide-react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { formatDateTimeIst } from "@/lib/utils";

export interface EditableBrandRow {
  id: string;
  brand_name: string;
  display_name?: string | null;
  tone: "warm_concise" | "formal" | "friendly";
  languages: string[];
  allowed_actions: string[];
  disabled_actions?: string[] | null;
  greeting_template?: string | null;
  closing_template?: string | null;
  reminder_template?: string | null;
  voice_fallback_enabled?: boolean | null;
  ops_contact: string;
  is_active?: boolean | null;
  updated_at: string;
}

export interface BrandAuditLogRow {
  id: string;
  brand_name: string;
  changed_by_email: string;
  changed_at: string;
}

const ALL_LANGS = ["en", "hi", "hinglish", "ta"] as const;
const TOGGLEABLE_ACTIONS = [
  "reattempt",
  "address_update",
  "prepaid",
  "rto",
] as const;

export function BrandSettingsEditor({
  initialBrands,
  initialAuditLogs,
}: {
  initialBrands: EditableBrandRow[];
  initialAuditLogs: BrandAuditLogRow[];
}) {
  const toast = useToast();
  const [brands, setBrands] = React.useState(initialBrands);
  const [selectedId, setSelectedId] = React.useState(initialBrands[0]?.id ?? "");
  const [auditLogs, setAuditLogs] = React.useState(initialAuditLogs);

  const active = brands.find((b) => b.id === selectedId) ?? brands[0];
  const [displayName, setDisplayName] = React.useState(active?.display_name ?? "");
  const [tone, setTone] = React.useState<EditableBrandRow["tone"]>(
    active?.tone ?? "warm_concise"
  );
  const [languages, setLanguages] = React.useState<string[]>(
    active?.languages ?? ["en", "hi", "hinglish", "ta"]
  );
  const [allowedActions, setAllowedActions] = React.useState<string[]>(
    active?.allowed_actions ?? ["reattempt", "address_update", "prepaid", "rto", "opt_out"]
  );
  const [voiceEnabled, setVoiceEnabled] = React.useState(
    Boolean(active?.voice_fallback_enabled)
  );
  const [opsContact, setOpsContact] = React.useState(
    active?.ops_contact ?? "Dellivery Support (ops desk)"
  );
  const [greetingTemplate, setGreetingTemplate] = React.useState(
    active?.greeting_template ?? ""
  );
  const [closingTemplate, setClosingTemplate] = React.useState(
    active?.closing_template ?? ""
  );
  const [reminderTemplate, setReminderTemplate] = React.useState(
    active?.reminder_template ?? ""
  );
  const [isActive, setIsActive] = React.useState(active?.is_active !== false);

  const [previewLang, setPreviewLang] = React.useState<"en" | "hi" | "hinglish" | "ta">("en");
  const [previewReason, setPreviewReason] = React.useState<
    "CUSTOMER_NOT_REACHABLE" | "ADDRESS_ISSUE" | "COD_NOT_READY" | "CUSTOMER_REFUSED" | "FUTURE_DELIVERY_REQUESTED"
  >("CUSTOMER_NOT_REACHABLE");
  const [previewText, setPreviewText] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [statusMsg, setStatusMsg] = React.useState<{ ok: boolean; text: string } | null>(null);

  const selectBrand = (b: EditableBrandRow) => {
    setSelectedId(b.id);
    setDisplayName(b.display_name ?? "");
    setTone(b.tone);
    setLanguages(b.languages ?? ["en"]);
    setAllowedActions(b.allowed_actions ?? ["reattempt", "address_update", "opt_out"]);
    setVoiceEnabled(Boolean(b.voice_fallback_enabled));
    setOpsContact(b.ops_contact ?? "Dellivery Support (ops desk)");
    setGreetingTemplate(b.greeting_template ?? "");
    setClosingTemplate(b.closing_template ?? "");
    setReminderTemplate(b.reminder_template ?? "");
    setIsActive(b.is_active !== false);
    setPreviewText(null);
    setStatusMsg(null);
  };

  const toggleItem = (list: string[], value: string) =>
    list.includes(value) ? list.filter((x) => x !== value) : [...list, value];

  const payload = () => {
    const allowedWithOptOut = Array.from(new Set([...allowedActions, "opt_out"]));
    const disabled = TOGGLEABLE_ACTIONS.filter((a) => !allowedWithOptOut.includes(a));
    return {
      display_name: displayName.trim() || null,
      tone,
      languages,
      allowed_actions: allowedWithOptOut,
      disabled_actions: disabled,
      greeting_template: greetingTemplate.trim() || null,
      closing_template: closingTemplate.trim() || null,
      reminder_template: reminderTemplate.trim() || null,
      voice_fallback_enabled: voiceEnabled,
      ops_contact: opsContact.trim(),
      is_active: isActive,
    };
  };

  const handlePreview = async () => {
    if (!active) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/ops/brands/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brandName: active.brand_name,
          language: previewLang,
          reasonCode: previewReason,
          config: payload(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.message) {
        setStatusMsg({ ok: false, text: data.error ?? "Preview failed" });
        return;
      }
      setPreviewText(data.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSave = async () => {
    if (!active) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/ops/brands/${encodeURIComponent(active.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload()),
      });
      const data = (await res.json().catch(() => ({}))) as {
        brand?: EditableBrandRow;
        error?: string;
      };
      if (!res.ok || !data.brand) {
        const msg = data.error ?? `Save failed (${res.status})`;
        setStatusMsg({ ok: false, text: msg });
        toast.push({ title: "Save failed", description: msg, tone: "error" });
        return;
      }
      setBrands((prev) =>
        prev.map((b) => (b.id === data.brand!.id ? data.brand! : b))
      );
      setAuditLogs((prev) => [
        {
          id: `local_${Date.now()}`,
          brand_name: data.brand!.brand_name,
          changed_by_email: "you",
          changed_at: new Date().toISOString(),
        },
        ...prev,
      ]);
      const okMsg = `Saved policy for ${data.brand.brand_name}`;
      setStatusMsg({ ok: true, text: okMsg });
      toast.push({ title: "Brand policy updated", description: okMsg, tone: "success" });
    } finally {
      setBusy(false);
    }
  };

  if (!active) return null;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Brand List */}
        <Card className="lg:col-span-3 divide-y divide-border/70 overflow-hidden h-fit">
          {brands.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => selectBrand(b)}
              className={`relative w-full px-4 py-3 text-left flex items-center justify-between gap-2 text-xs transition-colors ${
                b.id === active.id
                  ? "bg-primary-soft text-primary font-semibold"
                  : "hover:bg-surface-elevated text-foreground"
              }`}
            >
              {b.id === active.id && (
                <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-r bg-primary" />
              )}
              <span className="truncate">{b.brand_name}</span>
              <Badge
                variant={b.is_active !== false ? "success" : "secondary"}
                className="text-[10px] py-0 px-1.5"
              >
                {b.is_active !== false ? "Active" : "Off"}
              </Badge>
            </button>
          ))}
        </Card>

        {/* Editor */}
        <Card className="lg:col-span-9">
          <CardHeader className="flex flex-row items-start justify-between gap-4">
            <div>
              <CardTitle>{active.brand_name}</CardTitle>
              <CardDescription>
                Safety rules (STOP opt-out, PII masking, max 1 reminder, zero discounts/refunds) are immutable.
              </CardDescription>
            </div>
            <Badge variant="outline">
              <ShieldCheck className="h-3 w-3" />
              Admin RBAC
            </Badge>
          </CardHeader>
          <CardContent className="space-y-5">
            {statusMsg && (
              <div
                className={`rounded-md border px-3 py-2 text-xs ${
                  statusMsg.ok
                    ? "border-success-border bg-success-soft text-success"
                    : "border-danger-border bg-danger-soft text-danger"
                }`}
              >
                {statusMsg.text}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <label className="space-y-1.5 text-xs font-medium text-foreground">
                Display Identity
                <Input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder={active.brand_name}
                />
              </label>

              <label className="space-y-1.5 text-xs font-medium text-foreground block">
                Communication Tone
                <Select
                  value={tone}
                  onChange={(e) => setTone(e.target.value as EditableBrandRow["tone"])}
                  className="w-full"
                >
                  <option value="warm_concise">Warm &amp; concise</option>
                  <option value="friendly">Friendly &amp; conversational</option>
                  <option value="formal">Formal &amp; professional</option>
                </Select>
              </label>

              <label className="space-y-1.5 text-xs font-medium text-foreground sm:col-span-2">
                Support Contact
                <Input
                  value={opsContact}
                  onChange={(e) => setOpsContact(e.target.value)}
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <p className="text-xs font-medium text-foreground">Supported Languages</p>
                <div className="flex flex-wrap gap-2">
                  {ALL_LANGS.map((l) => (
                    <label
                      key={l}
                      className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface-elevated px-2.5 py-1.5 text-xs cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        className="accent-[var(--primary)]"
                        checked={languages.includes(l)}
                        onChange={() => setLanguages((prev) => toggleItem(prev, l))}
                      />
                      <span className="uppercase font-medium">{l}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-foreground">Allowed Actions</p>
                <div className="flex flex-wrap gap-2">
                  {TOGGLEABLE_ACTIONS.map((a) => (
                    <label
                      key={a}
                      className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface-elevated px-2.5 py-1.5 text-xs cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        className="accent-[var(--primary)]"
                        checked={allowedActions.includes(a)}
                        onChange={() => setAllowedActions((prev) => toggleItem(prev, a))}
                      />
                      <span className="capitalize">{a.replaceAll("_", " ")}</span>
                    </label>
                  ))}
                  <span className="inline-flex items-center gap-1 rounded-md border border-success-border bg-success-soft px-2 py-1 text-[10px] font-medium text-success">
                    <CheckCircle2 className="h-3 w-3" />
                    opt_out (locked ON)
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-6 text-xs">
              <label className="inline-flex items-center gap-2 font-medium text-foreground cursor-pointer">
                <input
                  type="checkbox"
                  className="accent-[var(--primary)]"
                  checked={voiceEnabled}
                  onChange={(e) => setVoiceEnabled(e.target.checked)}
                />
                Enable voice-call fallback
              </label>
              <label className="inline-flex items-center gap-2 font-medium text-foreground cursor-pointer">
                <input
                  type="checkbox"
                  className="accent-[var(--primary)]"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                />
                Configuration active
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="space-y-1.5 text-xs font-medium text-foreground">
                Greeting (optional)
                <Input
                  value={greetingTemplate}
                  onChange={(e) => setGreetingTemplate(e.target.value)}
                  placeholder="Welcome from {brand}"
                />
              </label>
              <label className="space-y-1.5 text-xs font-medium text-foreground">
                Reminder (max 1)
                <Input
                  value={reminderTemplate}
                  onChange={(e) => setReminderTemplate(e.target.value)}
                  placeholder="Order {awb} reminder"
                />
              </label>
              <label className="space-y-1.5 text-xs font-medium text-foreground">
                Closing (optional)
                <Input
                  value={closingTemplate}
                  onChange={(e) => setClosingTemplate(e.target.value)}
                  placeholder="Thanks for shopping!"
                />
              </label>
            </div>

            {/* Safe Preview */}
            <div className="rounded-lg border border-border bg-surface-elevated p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-foreground">Safe Preview:</span>
                <Select
                  value={previewLang}
                  onChange={(e) => setPreviewLang(e.target.value as "en" | "hi" | "hinglish" | "ta")}
                  className="h-8"
                >
                  <option value="en">EN</option>
                  <option value="hi">HI</option>
                  <option value="hinglish">Hinglish</option>
                  <option value="ta">TA</option>
                </Select>
                <Select
                  value={previewReason}
                  onChange={(e) => setPreviewReason(e.target.value as typeof previewReason)}
                  className="h-8"
                >
                  <option value="CUSTOMER_NOT_REACHABLE">Unreachable</option>
                  <option value="ADDRESS_ISSUE">Address issue</option>
                  <option value="COD_NOT_READY">COD not ready</option>
                  <option value="CUSTOMER_REFUSED">Refused</option>
                  <option value="FUTURE_DELIVERY_REQUESTED">Future delivery</option>
                </Select>
                <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void handlePreview()}>
                  <Eye className="h-3.5 w-3.5" />
                  Preview
                </Button>
                <Button type="button" size="sm" disabled={busy} onClick={() => void handleSave()} className="ml-auto">
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                  Save Config
                </Button>
              </div>
              {previewText && (
                <p className="rounded-md bg-surface border border-border p-3 text-xs text-foreground leading-relaxed">
                  {previewText}
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Audit History */}
      <Card>
        <CardHeader>
          <CardTitle>Configuration Audit History</CardTitle>
          <CardDescription>Immutable log of brand policy updates.</CardDescription>
        </CardHeader>
        <CardContent>
          {auditLogs.length === 0 ? (
            <p className="text-xs text-muted-foreground">No configuration edits recorded yet.</p>
          ) : (
            <div className="divide-y divide-border/70 text-xs">
              {auditLogs.map((log) => (
                <div key={log.id} className="flex items-center justify-between py-2.5">
                  <span>
                    <strong className="font-semibold text-foreground">{log.brand_name}</strong>{" "}
                    updated by <span className="font-mono text-muted-foreground">{log.changed_by_email}</span>
                  </span>
                  <span className="text-subtle-foreground tabular-nums">
                    {formatDateTimeIst(log.changed_at)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
