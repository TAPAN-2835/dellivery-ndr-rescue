import { z } from "zod";
import { containsForbiddenPromise } from "@/lib/safety/promise-guard";
import { buildOpeningMessage } from "@/lib/agent/messages";
import type { NdrReasonCode, SupportedLanguage } from "@/lib/schemas/ndr";

export const brandToneSchema = z.enum(["warm_concise", "formal", "friendly"]);
export const brandActionSchema = z.enum([
  "reattempt",
  "address_update",
  "prepaid",
  "rto",
  "opt_out",
]);
export const brandLanguageSchema = z.enum(["en", "hi", "hinglish", "ta"]);

export type BrandTone = z.infer<typeof brandToneSchema>;
export type BrandAction = z.infer<typeof brandActionSchema>;

/**
 * Validated payload for admin updates to brand_configs.
 * Safety rule: opt_out is always forced ON server-side; discounts/refunds
 * are forbidden in all templates.
 */
export const brandConfigUpdateSchema = z
  .object({
    display_name: z.string().trim().min(1).max(80).nullable().optional(),
    tone: brandToneSchema,
    languages: z.array(brandLanguageSchema).min(1, "At least one language is required"),
    allowed_actions: z.array(brandActionSchema).min(1, "At least one action is required"),
    disabled_actions: z.array(brandActionSchema).default([]),
    greeting_template: z.string().trim().max(240).nullable().optional(),
    closing_template: z.string().trim().max(240).nullable().optional(),
    reminder_template: z.string().trim().max(240).nullable().optional(),
    voice_fallback_enabled: z.boolean().default(false),
    ops_contact: z.string().trim().min(3).max(120),
    is_active: z.boolean().default(true),
  })
  .superRefine((val, ctx) => {
    for (const field of [
      "greeting_template",
      "closing_template",
      "reminder_template",
    ] as const) {
      const txt = val[field];
      if (txt && containsForbiddenPromise(txt).violated) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [field],
          message:
            "Brand templates cannot promise refunds, discounts, cashback, or free delivery.",
        });
      }
    }
  });

export type BrandConfigUpdateInput = z.infer<typeof brandConfigUpdateSchema>;

export interface BrandPolicy {
  brandName: string;
  displayName: string;
  tone: BrandTone;
  languages: SupportedLanguage[];
  allowedActions: BrandAction[];
  disabledActions: BrandAction[];
  greetingTemplate: string | null;
  closingTemplate: string | null;
  reminderTemplate: string | null;
  voiceFallbackEnabled: boolean;
  opsContact: string;
  isActive: boolean;
  // Immutable Dellivery safety invariants (brand config can NEVER override these)
  readonly allowDiscounts: false;
  readonly allowRefundPromises: false;
  readonly maxReminders: 1;
}

export const DEFAULT_BRAND_POLICY: BrandPolicy = {
  brandName: "default",
  displayName: "Dellivery",
  tone: "warm_concise",
  languages: ["en", "hi", "hinglish", "ta"],
  allowedActions: ["reattempt", "address_update", "prepaid", "rto", "opt_out"],
  disabledActions: [],
  greetingTemplate: null,
  closingTemplate: null,
  reminderTemplate: null,
  voiceFallbackEnabled: false,
  opsContact: "Dellivery Support (ops desk)",
  isActive: true,
  allowDiscounts: false,
  allowRefundPromises: false,
  maxReminders: 1,
};

export function normalizeBrandPolicy(raw: {
  brand_name: string;
  display_name?: string | null;
  tone: BrandTone;
  languages: string[];
  allowed_actions: string[];
  disabled_actions?: string[] | null;
  greeting_template?: string | null;
  closing_template?: string | null;
  reminder_template?: string | null;
  voice_fallback_enabled?: boolean | null;
  ops_contact?: string | null;
  is_active?: boolean | null;
}): BrandPolicy {
  const validLangs = raw.languages.filter(
    (l): l is SupportedLanguage =>
      l === "en" || l === "hi" || l === "hinglish" || l === "ta"
  );
  const allowedSet = new Set<BrandAction>(
    raw.allowed_actions.filter(
      (a): a is BrandAction =>
        a === "reattempt" ||
        a === "address_update" ||
        a === "prepaid" ||
        a === "rto" ||
        a === "opt_out"
    )
  );
  // Mandatory safety invariant: STOP / opt_out can NEVER be disabled
  allowedSet.add("opt_out");

  const disabledSet = new Set<BrandAction>(
    (raw.disabled_actions ?? []).filter(
      (a): a is BrandAction =>
        a === "reattempt" ||
        a === "address_update" ||
        a === "prepaid" ||
        a === "rto"
    )
  );

  return {
    brandName: raw.brand_name,
    displayName: raw.display_name?.trim() || raw.brand_name,
    tone: raw.tone,
    languages: validLangs.length > 0 ? validLangs : ["en", "hi", "hinglish", "ta"],
    allowedActions: Array.from(allowedSet),
    disabledActions: Array.from(disabledSet),
    greetingTemplate: raw.greeting_template?.trim() || null,
    closingTemplate: raw.closing_template?.trim() || null,
    reminderTemplate: raw.reminder_template?.trim() || null,
    voiceFallbackEnabled: Boolean(raw.voice_fallback_enabled),
    opsContact: raw.ops_contact?.trim() || DEFAULT_BRAND_POLICY.opsContact,
    isActive: raw.is_active !== false,
    allowDiscounts: false,
    allowRefundPromises: false,
    maxReminders: 1,
  };
}

/**
 * Strictly resolve brand policy by trusted TMS shipment.brand only.
 * Inactive or missing configs safely fall back to DEFAULT_BRAND_POLICY.
 */
export function resolveEffectiveBrandPolicy(
  trustedBrandName: string,
  registry: Map<string, BrandPolicy>
): BrandPolicy {
  const key = trustedBrandName.trim().toLowerCase();
  const matched = registry.get(key);
  if (!matched || !matched.isActive) {
    return {
      ...DEFAULT_BRAND_POLICY,
      brandName: trustedBrandName,
      displayName: trustedBrandName || DEFAULT_BRAND_POLICY.displayName,
    };
  }
  return matched;
}

export function isBrandActionAllowed(
  policy: BrandPolicy,
  action: BrandAction
): boolean {
  if (action === "opt_out") return true; // Mandatory STOP compliance
  return (
    policy.allowedActions.includes(action) &&
    !policy.disabledActions.includes(action)
  );
}

export function canEditBrandConfigs(role: string): boolean {
  return role === "admin" || role === "lead";
}

function tonePrefix(tone: BrandTone, lang: SupportedLanguage): string {
  if (tone === "formal") {
    if (lang === "hi") return "नमस्कार।";
    if (lang === "ta") return "வணக்கம்.";
    return "Good day.";
  }
  if (tone === "friendly") {
    if (lang === "hi") return "नमस्ते! 😊";
    if (lang === "ta") return "வணக்கம்! 😊";
    if (lang === "hinglish") return "Hey!";
    return "Hi there!";
  }
  return "";
}

/**
 * Render a safe preview message for the Ops Console Brand Settings editor.
 * Never performs any TMS call or mutates persisted data.
 */
export function renderBrandMessagePreview(params: {
  policy: BrandPolicy;
  language: SupportedLanguage;
  reasonCode: NdrReasonCode;
  awb?: string;
  codAmount?: number;
  itemName?: string;
}): string {
  const { policy, language, reasonCode } = params;
  const base = buildOpeningMessage({
    reasonCode,
    language,
    brand: policy.displayName,
    awb: params.awb ?? "DLVPREVIEW01",
    codAmount: params.codAmount ?? 699,
    itemName: params.itemName ?? "Sample Item",
  });

  const prefix = policy.greetingTemplate
    ? policy.greetingTemplate.replaceAll("{brand}", policy.displayName)
    : tonePrefix(policy.tone, language);

  const combined = prefix ? `${prefix} ${base}` : base;
  const check = containsForbiddenPromise(combined);
  if (check.violated) {
    return base;
  }
  return combined;
}
