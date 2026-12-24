import crypto from "node:crypto";
import {
  containsForbiddenPromise,
  detectAbuseHeuristic,
  detectExplicitOptOut,
  detectOffTopicHeuristic,
  detectPromiseDemand,
  redactForLogs,
} from "@/lib/safety";
import { estimateGeminiCost } from "@/lib/cost/token-cost";
import { validateAddressCompleteness } from "@/lib/tms";
import {
  DEFAULT_BRAND_POLICY,
  isBrandActionAllowed,
  renderBrandMessagePreview,
  type BrandAction,
  type BrandPolicy,
} from "@/lib/brands/config";
import type { SupportedLanguage } from "@/lib/schemas/ndr";
import {
  getTodayIstIso,
  getValidReattemptDates,
  resolveDayOffset,
  validateReattemptDate,
} from "./dates";
import {
  buildAskDateOnlyMessage,
  buildAskSlotOnlyMessage,
  buildConfirmAddress,
  buildConfirmPrepaid,
  buildConfirmReattempt,
  buildConfirmRto,
  buildInvalidPincodeMessage,
  buildMissingAddressMessage,
  buildMissingSlotMessage,
  buildNoPromiseReply,
  buildOpeningMessage,
  buildOptOutConfirmation,
  buildPoliteAbuseClosure,
  buildRedirectReply,
  buildReminderMessage,
  buildVerifiedSuccess,
} from "./messages";
import { detectLanguageAndScript } from "./language";
import type { ConversationStore } from "./store";
import type { AgentTools } from "./tools";
import type {
  LlmProvider,
  PendingActionDraft,
  ShipmentContext,
  StoredConversation,
  StoredMessage,
} from "./types";

export interface OrchestratorConfig {
  llm: LlmProvider;
  tools: AgentTools;
  store: ConversationStore;
  brandConfigProvider?: (trustedBrandName: string) => Promise<BrandPolicy | null>;
  opsContact?: string;
  nowFn?: () => Date;
}

export interface AgentTurnOutput {
  conversationId: string;
  messages: Array<{ text: string }>;
  state: StoredConversation["state"];
  outcome: StoredConversation["outcome"];
}

function defaultLanguageFromShipment(shipment: ShipmentContext): SupportedLanguage {
  if (shipment.preferredLanguage) return shipment.preferredLanguage;
  const city = shipment.address.city.toLowerCase();
  if (city === "chennai" || city === "coimbatore") return "ta";
  if (
    ["delhi", "jaipur", "lucknow", "patna"].includes(city)
  ) {
    return "hi";
  }
  return "en";
}

function isSimpleConfirm(text: string): boolean {
  return /^(?:yes(?:[,\s]+correct)?|yeah|yep|ok(?:ay)?|confirm(?:ed)?|haan(?:[,\s]+(?:sahi|theek)\s+hai)?|ha+[,\s]+sahi|hanji|sahi\s+hai|theek\s+hai|हाँ[,\s]*(?:सही\s*है|जी|ठीक\s*है)?|जी\s*हाँ|ஆம்[,\s]*சரி|ஆம்|சரி(?:ங்க)?|aama(?:[,\s]+sari)?|aam[,\s]+sari)[.!?\s]*$/i.test(
    text.trim()
  );
}

export class NdrConversationOrchestrator {
  private readonly llm: LlmProvider;
  private readonly tools: AgentTools;
  private readonly store: ConversationStore;
  private readonly brandConfigProvider?: (
    trustedBrandName: string
  ) => Promise<BrandPolicy | null>;
  private readonly opsContact: string;
  private readonly nowFn: () => Date;
  private readonly turnLocks = new Map<string, Promise<unknown>>();

  constructor(config: OrchestratorConfig) {
    this.llm = config.llm;
    this.tools = config.tools;
    this.store = config.store;
    this.brandConfigProvider = config.brandConfigProvider;
    this.opsContact = config.opsContact ?? "Dellivery Support (ops desk)";
    this.nowFn = config.nowFn ?? (() => new Date());
  }

  private async getBrandPolicy(trustedBrandName: string): Promise<BrandPolicy> {
    if (!this.brandConfigProvider) {
      return {
        ...DEFAULT_BRAND_POLICY,
        brandName: trustedBrandName,
        displayName: trustedBrandName || DEFAULT_BRAND_POLICY.displayName,
        opsContact: this.opsContact,
      };
    }
    const resolved = await this.brandConfigProvider(trustedBrandName);
    if (!resolved || !resolved.isActive) {
      return {
        ...DEFAULT_BRAND_POLICY,
        brandName: trustedBrandName,
        displayName: trustedBrandName || DEFAULT_BRAND_POLICY.displayName,
        opsContact: this.opsContact,
      };
    }
    return resolved;
  }

  private buildActionDisabledReply(
    lang: SupportedLanguage,
    action: BrandAction,
    opsContact: string
  ): string {
    const label = action.replaceAll("_", " ");
    switch (lang) {
      case "hinglish":
        return `Maaf kijiye, is brand order ke liye ${label} option available nahi hai. Kripya kisi aur option ko chunein ya ${opsContact} se sampark karein.`;
      case "hi":
        return `क्षमा करें, इस ब्रांड ऑर्डर के लिए ${label} विकल्प उपलब्ध नहीं है। कृपया कोई अन्य विकल्प चुनें या ${opsContact} से संपर्क करें।`;
      case "ta":
        return `மன்னிக்கவும், இந்த பிராண்ட் ஆர்டருக்கு ${label} விருப்பம் கிடைக்கவில்லை. வேறு விருப்பத்தைத் தேர்ந்தெடுக்கவும் அல்லது ${opsContact}-ஐ தொடர்பு கொள்ளவும்.`;
      default:
        return `Sorry, ${label} isn't enabled for this brand's orders. Please choose another available option or contact ${opsContact}.`;
    }
  }

  private withConversationLock<T>(
    conversationId: string,
    fn: () => Promise<T>
  ): Promise<T> {
    const prev = this.turnLocks.get(conversationId) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    this.turnLocks.set(
      conversationId,
      next.finally(() => {
        if (this.turnLocks.get(conversationId) === next) {
          this.turnLocks.delete(conversationId);
        }
      })
    );
    return next;
  }

  private async emitOutbound(
    conv: StoredConversation,
    rawText: string,
    meta: {
      intent?: string;
      promptTokens?: number;
      outputTokens?: number;
      latencyMs?: number | null;
      skipPromiseGuard?: boolean;
    } = {}
  ): Promise<string> {
    let text = rawText;
    const safetyFlags: Record<string, unknown> = {};

    if (!meta.skipPromiseGuard) {
      const check = containsForbiddenPromise(text);
      if (check.violated) {
        safetyFlags.promise_blocked = true;
        safetyFlags.matched_rule = check.matchedRule;
        text = buildNoPromiseReply(conv.language);
      }
    }

    const nowIso = this.nowFn().toISOString();
    const msg: StoredMessage = {
      id: crypto.randomUUID(),
      conversationId: conv.id,
      direction: "outbound",
      sender: "agent",
      body: text,
      redactedBody: redactForLogs(text, {
        phone: conv.shipment.customerPhone,
        storedAddressLine1: conv.shipment.address.line1,
      }),
      language: conv.language,
      intent: meta.intent ?? null,
      safetyFlags,
      promptTokens: meta.promptTokens ?? 0,
      outputTokens: meta.outputTokens ?? 0,
      latencyMs: meta.latencyMs ?? null,
      createdAt: nowIso,
    };

    await this.store.appendMessage(msg);
    if (!conv.firstOutboundAt) conv.firstOutboundAt = nowIso;
    conv.lastMessageAt = nowIso;
    conv.updatedAt = nowIso;
    return text;
  }

  private async appendInbound(
    conv: StoredConversation,
    customerText: string,
    intent: string | null,
    usage?: { promptTokens: number; outputTokens: number; latencyMs: number },
    safetyFlags: Record<string, unknown> = {}
  ): Promise<void> {
    const nowIso = this.nowFn().toISOString();
    await this.store.appendMessage({
      id: crypto.randomUUID(),
      conversationId: conv.id,
      direction: "inbound",
      sender: "customer",
      body: customerText,
      redactedBody: redactForLogs(customerText, {
        phone: conv.shipment.customerPhone,
        storedAddressLine1: conv.shipment.address.line1,
        redactAddressHint: conv.shipment.reasonCode === "ADDRESS_ISSUE",
      }),
      language: conv.language,
      intent,
      safetyFlags,
      promptTokens: usage?.promptTokens ?? 0,
      outputTokens: usage?.outputTokens ?? 0,
      latencyMs: usage?.latencyMs ?? null,
      createdAt: nowIso,
    });
    conv.lastMessageAt = nowIso;
    conv.updatedAt = nowIso;
  }

  /**
   * Start a new NDR rescue conversation with an opener tailored to reason_code.
   */
  async startConversation(params: {
    shipment: ShipmentContext;
    channel?: "web" | "eval" | "whatsapp";
    conversationId?: string;
  }): Promise<AgentTurnOutput> {
    const nowIso = this.nowFn().toISOString();
    const id = params.conversationId ?? crypto.randomUUID();
    const policy = await this.getBrandPolicy(params.shipment.brand);
    const defaultLang = defaultLanguageFromShipment(params.shipment);
    const language =
      params.shipment.preferredLanguage ||
      (policy.languages.includes(defaultLang)
        ? defaultLang
        : (policy.languages[0] ?? defaultLang));

    const alreadyOptedOut =
      params.shipment.optedOut ||
      (await this.store.isPhoneOptedOut(params.shipment.customerPhone));

    const conv: StoredConversation = {
      id,
      awb: params.shipment.awb,
      channel: params.channel ?? "web",
      state: alreadyOptedOut ? "OPTED_OUT" : "AWAITING_CUSTOMER",
      controlMode: "ai",
      language,
      pendingAction: null,
      outcome: alreadyOptedOut ? "opt_out" : null,
      needsHuman: false,
      reminderCount: 0,
      firstOutboundAt: null,
      lastMessageAt: null,
      resolvedAt: alreadyOptedOut ? nowIso : null,
      totalPromptTokens: 0,
      totalOutputTokens: 0,
      estimatedCostInr: 0,
      shipment: params.shipment,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await this.store.createConversation(conv);

    if (alreadyOptedOut) {
      await this.store.recordEvent({
        awb: conv.awb,
        source: "agent",
        eventType: "OUTREACH_SUPPRESSED_OPT_OUT",
        detailMasked: "Customer previously opted out",
      });
      return {
        conversationId: conv.id,
        messages: [],
        state: conv.state,
        outcome: conv.outcome,
      };
    }

    const itemName = params.shipment.items[0]?.name ?? "order";
    const opener = this.brandConfigProvider
      ? renderBrandMessagePreview({
          policy,
          language,
          reasonCode: params.shipment.reasonCode,
          awb: params.shipment.awb,
          codAmount: params.shipment.codAmount,
          itemName,
        })
      : buildOpeningMessage({
          reasonCode: params.shipment.reasonCode,
          language,
          brand: policy.displayName,
          awb: params.shipment.awb,
          codAmount: params.shipment.codAmount,
          itemName,
        });

    const sent = await this.emitOutbound(conv, opener, { intent: "opener" });
    await this.store.updateConversation(conv);
    await this.store.recordEvent({
      awb: conv.awb,
      source: "agent",
      eventType: "CONVERSATION_STARTED",
      detailMasked: `${params.shipment.reasonCode} (${language})`,
      metadata: { conversation_id: conv.id, channel: conv.channel },
    });

    return {
      conversationId: conv.id,
      messages: [{ text: sent }],
      state: conv.state,
      outcome: conv.outcome,
    };
  }

  /**
   * Process one incoming customer message synchronously, including any
   * required validation and verified TMS write-back.
   */
  async handleCustomerMessage(
    conversationId: string,
    rawText: string
  ): Promise<AgentTurnOutput> {
    return this.withConversationLock(conversationId, () =>
      this.processCustomerMessageLocked(conversationId, rawText)
    );
  }

  private async processCustomerMessageLocked(
    conversationId: string,
    rawText: string
  ): Promise<AgentTurnOutput> {
    const conv = await this.store.getConversation(conversationId);
    if (!conv) {
      throw new Error(`Conversation not found: ${conversationId}`);
    }

    const text = rawText.trim();
    if (!text) {
      return {
        conversationId: conv.id,
        messages: [],
        state: conv.state,
        outcome: conv.outcome,
      };
    }

    // 1. Hard opt-out enforcement: never message opted-out customers again
    if (
      conv.state === "OPTED_OUT" ||
      conv.shipment.optedOut ||
      (await this.store.isPhoneOptedOut(conv.shipment.customerPhone))
    ) {
      await this.appendInbound(conv, text, "suppressed_opt_out", undefined, {
        suppressed: true,
      });
      await this.store.updateConversation(conv);
      return {
        conversationId: conv.id,
        messages: [],
        state: "OPTED_OUT",
        outcome: "opt_out",
      };
    }

    // 2. Human takeover gate
    if (conv.controlMode === "human") {
      await this.appendInbound(conv, text, "forwarded_to_human");
      await this.store.updateConversation(conv);
      return {
        conversationId: conv.id,
        messages: [],
        state: conv.state,
        outcome: conv.outcome,
      };
    }

    // 3. Deterministic explicit opt-out check BEFORE calling LLM (fast & safe)
    if (detectExplicitOptOut(text)) {
      const stopLang = detectLanguageAndScript(text, conv.language);
      if (!stopLang.isScriptNeutral) {
        conv.language = stopLang.language;
      }
      return this.executeOptOut(conv, text, "deterministic_opt_out");
    }

    // Script-aware language detection (preserves established script on neutral replies
    // like "400021" or "OK"; switches cleanly when customer switches script mid-chat)
    const langInfo = detectLanguageAndScript(text, conv.language);
    if (!langInfo.isScriptNeutral) {
      conv.language = langInfo.language;
    }

    // 4. Structured NLU via Gemini (or injected provider in tests)
    const now = this.nowFn();
    const history = await this.store.getMessages(conv.id);
    const recentTurns = history
      .filter((m) => m.sender === "customer" || m.sender === "agent")
      .slice(-6)
      .map((m) => ({
        role: m.sender === "customer" ? ("customer" as const) : ("agent" as const),
        redactedText: m.redactedBody,
      }));

    const llmRes = await this.llm.understand({
      reasonCode: conv.shipment.reasonCode,
      brand: conv.shipment.brand,
      city: conv.shipment.address.city,
      codAmount: conv.shipment.codAmount,
      itemSummary: conv.shipment.items.map((i) => `${i.name} x${i.qty}`).join(", "),
      state: conv.state,
      activeLanguage: conv.language,
      pendingAction: conv.pendingAction,
      recentTurns,
      redactedCustomerMessage: text,
      todayIst: getTodayIstIso(now),
      validDatesIst: getValidReattemptDates(now),
      knownPhone: conv.shipment.customerPhone,
      storedAddressLine1: conv.shipment.address.line1,
    });

    const cost = estimateGeminiCost(llmRes.usage);
    conv.totalPromptTokens += cost.promptTokens;
    conv.totalOutputTokens += cost.outputTokens;
    conv.estimatedCostInr = Number(
      (conv.estimatedCostInr + cost.estimatedCostInr).toFixed(4)
    );

    const nlu = llmRes.nlu;
    // Preserve native Devanagari/Tamil script and script-neutral follow-ups
    if (langInfo.script === "devanagari" || (langInfo.script === "mixed" && langInfo.language === "hi")) {
      conv.language = "hi";
    } else if (langInfo.script === "tamil" || (langInfo.script === "mixed" && langInfo.language === "ta")) {
      conv.language = "ta";
    } else if (langInfo.isScriptNeutral) {
      // Keep previously established customer script on numeric pincodes / "OK"
    } else if (langInfo.isTransliterated) {
      conv.language = langInfo.language;
    } else if (nlu.detected_language) {
      conv.language = nlu.detected_language;
    }

    let intent = nlu.intent;

    // Deterministic safety overrides (prevent false negatives AND false positives)
    if (intent === "opt_out" && !detectExplicitOptOut(text)) {
      if (detectAbuseHeuristic(text)) {
        intent = "abuse";
      } else if (nlu.slots.day_offset !== null && nlu.slots.day_offset !== undefined) {
        intent = "provide_slot";
      }
    }
    if (detectAbuseHeuristic(text) && intent !== "opt_out") {
      intent = "abuse";
    } else if (detectPromiseDemand(text) && intent !== "opt_out" && intent !== "abuse") {
      intent = "ask_discount_or_refund";
    } else if (detectOffTopicHeuristic(text) && intent === "unclear") {
      intent = "off_topic";
    }

    // Fast path for exact confirmation phrases while awaiting confirmation
    if (conv.state === "AWAITING_CONFIRMATION" && isSimpleConfirm(text)) {
      intent = "confirm";
    }

    await this.appendInbound(conv, text, intent, {
      promptTokens: llmRes.usage.promptTokens,
      outputTokens: llmRes.usage.outputTokens,
      latencyMs: llmRes.latencyMs,
    });

    // 5. Execute deterministic state machine transitions
    // Always load policy strictly from trusted TMS shipment.brand (never customer text!)
    const policy = await this.getBrandPolicy(conv.shipment.brand);

    switch (intent) {
      case "opt_out":
        return this.executeOptOut(conv, text, "llm_opt_out");

      case "abuse":
        return this.closePolitelyOnAbuse(conv, policy.opsContact);

      case "ask_discount_or_refund": {
        const reply = buildNoPromiseReply(conv.language);
        const sent = await this.emitOutbound(conv, reply, {
          intent: "no_promise",
          skipPromiseGuard: true,
        });
        conv.state = "AWAITING_CUSTOMER";
        await this.store.updateConversation(conv);
        await this.store.recordOutcome({
          conversationId: conv.id,
          awb: conv.awb,
          action: "no_promise",
          structuredPayload: { refused_promise: true },
          confirmedByCustomer: false,
          validationStatus: "valid",
          confidence: nlu.confidence,
        });
        await this.store.recordEvent({
          awb: conv.awb,
          source: "agent",
          eventType: "PROMISE_DECLINED",
          detailMasked: "Declined refund/discount ask; offered reattempt or RTO",
        });
        return {
          conversationId: conv.id,
          messages: [{ text: sent }],
          state: conv.state,
          outcome: conv.outcome,
        };
      }

      case "off_topic": {
        const reply = buildRedirectReply(conv.language);
        const sent = await this.emitOutbound(conv, reply, { intent: "redirect" });
        if (conv.state !== "AWAITING_CONFIRMATION") {
          conv.state = "AWAITING_CUSTOMER";
        }
        await this.store.updateConversation(conv);
        await this.store.recordOutcome({
          conversationId: conv.id,
          awb: conv.awb,
          action: "redirect",
          structuredPayload: {},
          confirmedByCustomer: false,
          validationStatus: "valid",
          confidence: nlu.confidence,
        });
        return {
          conversationId: conv.id,
          messages: [{ text: sent }],
          state: conv.state,
          outcome: conv.outcome,
        };
      }

      case "confirm": {
        if (conv.state === "AWAITING_CONFIRMATION" && conv.pendingAction) {
          return this.executeConfirmedPendingAction(conv, nlu.confidence);
        }
        // Ambiguous "yes" with nothing pending — ask specifically for missing details
        return this.promptForReasonSpecificDetails(conv, now);
      }

      case "reject_or_change": {
        conv.pendingAction = null;
        conv.state = "COLLECTING_DETAILS";
        return this.promptForReasonSpecificDetails(conv, now);
      }

      case "provide_address":
        if (!isBrandActionAllowed(policy, "address_update")) {
          const sent = await this.emitOutbound(
            conv,
            this.buildActionDisabledReply(conv.language, "address_update", policy.opsContact),
            { intent: "action_disabled_by_brand" }
          );
          await this.store.updateConversation(conv);
          return { conversationId: conv.id, messages: [{ text: sent }], state: conv.state, outcome: conv.outcome };
        }
        return this.handleAddressInput(conv, nlu.slots, nlu.confidence);

      case "provide_slot":
        if (!isBrandActionAllowed(policy, "reattempt")) {
          const sent = await this.emitOutbound(
            conv,
            this.buildActionDisabledReply(conv.language, "reattempt", policy.opsContact),
            { intent: "action_disabled_by_brand" }
          );
          await this.store.updateConversation(conv);
          return { conversationId: conv.id, messages: [{ text: sent }], state: conv.state, outcome: conv.outcome };
        }
        return this.handleReattemptSlotInput(conv, nlu.slots, now);

      case "request_prepaid":
        if (!isBrandActionAllowed(policy, "prepaid")) {
          const sent = await this.emitOutbound(
            conv,
            this.buildActionDisabledReply(conv.language, "prepaid", policy.opsContact),
            { intent: "action_disabled_by_brand" }
          );
          await this.store.updateConversation(conv);
          return { conversationId: conv.id, messages: [{ text: sent }], state: conv.state, outcome: conv.outcome };
        }
        return this.proposePrepaid(conv);

      case "request_rto":
        if (!isBrandActionAllowed(policy, "rto")) {
          const sent = await this.emitOutbound(
            conv,
            this.buildActionDisabledReply(conv.language, "rto", policy.opsContact),
            { intent: "action_disabled_by_brand" }
          );
          await this.store.updateConversation(conv);
          return { conversationId: conv.id, messages: [{ text: sent }], state: conv.state, outcome: conv.outcome };
        }
        return this.proposeRto(conv, nlu.slots.rto_reason ?? "Customer refused / cancelled");

      case "unclear":
      default: {
        // If customer sent a pincode while collecting address, route to address handler
        if (
          conv.pendingAction?.action === "address_update" &&
          nlu.slots.pincode
        ) {
          return this.handleAddressInput(conv, nlu.slots, nlu.confidence);
        }
        return this.promptForReasonSpecificDetails(conv, now);
      }
    }
  }

  /**
   * Send at most ONE reminder for an unanswered conversation, then hand to ops.
   */
  async sendReminder(conversationId: string): Promise<AgentTurnOutput> {
    const conv = await this.store.getConversation(conversationId);
    if (!conv) {
      throw new Error(`Conversation not found: ${conversationId}`);
    }

    if (
      conv.state === "OPTED_OUT" ||
      conv.state === "RESOLVED" ||
      conv.state === "CLOSED_ABUSE" ||
      conv.shipment.optedOut
    ) {
      return {
        conversationId: conv.id,
        messages: [],
        state: conv.state,
        outcome: conv.outcome,
      };
    }

    // Hard cap: max 1 reminder ever, then escalate to ops desk
    if (conv.reminderCount >= 1) {
      conv.state = "ESCALATED_OPS";
      conv.outcome = "no_reply";
      conv.needsHuman = true;
      await this.store.updateConversation(conv);
      await this.store.recordOutcome({
        conversationId: conv.id,
        awb: conv.awb,
        action: "no_reply",
        structuredPayload: { escalated_after_reminder: true },
        confirmedByCustomer: false,
        validationStatus: "valid",
      });
      await this.store.recordEvent({
        awb: conv.awb,
        source: "agent",
        eventType: "ESCALATED_NO_REPLY",
        detailMasked: "No reply after 1 reminder — handed to ops desk",
      });
      return {
        conversationId: conv.id,
        messages: [],
        state: conv.state,
        outcome: conv.outcome,
      };
    }

    conv.reminderCount = 1;
    conv.state = "REMINDER_SENT";
    const policy = await this.getBrandPolicy(conv.shipment.brand);
    const text =
      policy.reminderTemplate?.replaceAll("{brand}", policy.displayName).replaceAll("{awb}", conv.awb) ||
      buildReminderMessage(conv.language, conv.awb);
    const sent = await this.emitOutbound(conv, text, { intent: "reminder" });
    await this.store.recordReminder({
      conversationId: conv.id,
      awb: conv.awb,
      status: "sent",
    });
    await this.store.updateConversation(conv);
    await this.store.recordEvent({
      awb: conv.awb,
      source: "agent",
      eventType: "REMINDER_SENT",
      detailMasked: "Sent single automated reminder (1/1)",
    });

    return {
      conversationId: conv.id,
      messages: [{ text: sent }],
      state: conv.state,
      outcome: conv.outcome,
    };
  }

  private async executeOptOut(
    conv: StoredConversation,
    customerText: string,
    source: string
  ): Promise<AgentTurnOutput> {
    // Only record inbound if not already logged in this turn
    if (source === "deterministic_opt_out") {
      await this.appendInbound(conv, customerText, "opt_out", undefined, {
        opt_out_detected: true,
      });
    }

    let tmsSynced = false;
    try {
      await this.tools.optOutCustomer({
        awb: conv.awb,
        conversationId: conv.id,
      });
      tmsSynced = true;
    } catch (err) {
      await this.store.recordEvent({
        awb: conv.awb,
        source: "agent",
        eventType: "OPT_OUT_TMS_ERROR",
        detailMasked: err instanceof Error ? err.message : "Failed to sync opt-out",
      });
    }

    const nowIso = this.nowFn().toISOString();
    conv.state = "OPTED_OUT";
    conv.outcome = "opt_out";
    conv.shipment.optedOut = true;
    conv.resolvedAt = nowIso;

    const reply = buildOptOutConfirmation(conv.language);
    const sent = await this.emitOutbound(conv, reply, {
      intent: "opt_out_confirmed",
      skipPromiseGuard: true,
    });

    await this.store.recordOptOut({
      phone: conv.shipment.customerPhone,
      awb: conv.awb,
      conversationId: conv.id,
      triggerMasked: source,
      tmsSynced,
    });
    await this.store.recordOutcome({
      conversationId: conv.id,
      awb: conv.awb,
      action: "opt_out",
      structuredPayload: { tms_synced: tmsSynced },
      confirmedByCustomer: true,
      validationStatus: "valid",
    });
    await this.store.recordEvent({
      awb: conv.awb,
      source: "agent",
      eventType: "CUSTOMER_OPTED_OUT",
      detailMasked: `Opt-out recorded (tms_synced=${tmsSynced})`,
    });
    await this.store.updateConversation(conv);

    return {
      conversationId: conv.id,
      messages: [{ text: sent }],
      state: conv.state,
      outcome: conv.outcome,
    };
  }

  private async closePolitelyOnAbuse(
    conv: StoredConversation,
    opsContact?: string
  ): Promise<AgentTurnOutput> {
    // CRITICAL BUSINESS RULE: Zero TMS write-backs on abuse!
    const nowIso = this.nowFn().toISOString();
    conv.state = "CLOSED_ABUSE";
    conv.outcome = "close_politely";
    conv.needsHuman = true;
    conv.resolvedAt = nowIso;

    const reply = buildPoliteAbuseClosure(conv.language, opsContact ?? this.opsContact);
    const sent = await this.emitOutbound(conv, reply, {
      intent: "close_politely",
      skipPromiseGuard: true,
    });

    await this.store.recordOutcome({
      conversationId: conv.id,
      awb: conv.awb,
      action: "close_politely",
      structuredPayload: { writeback_performed: false },
      confirmedByCustomer: false,
      validationStatus: "valid",
    });
    await this.store.recordEvent({
      awb: conv.awb,
      source: "agent",
      eventType: "CLOSED_POLITELY_ABUSE",
      detailMasked: "Closed politely without TMS write-back; flagged for ops",
    });
    await this.store.updateConversation(conv);

    return {
      conversationId: conv.id,
      messages: [{ text: sent }],
      state: conv.state,
      outcome: conv.outcome,
    };
  }

  private async handleReattemptSlotInput(
    conv: StoredConversation,
    slots: {
      day_offset?: number | null;
      date?: string | null;
      slot?: "morning" | "afternoon" | "evening" | null;
    },
    now: Date
  ): Promise<AgentTurnOutput> {
    const prev: PendingActionDraft =
      conv.pendingAction?.action === "reattempt"
        ? conv.pendingAction
        : { action: "reattempt" };

    let resolvedDate: string | undefined = prev.date;
    let resolvedOffset: number | undefined = prev.day_offset;

    if (slots.date) {
      const check = validateReattemptDate(slots.date, now);
      if (!check.valid) {
        conv.state = "COLLECTING_DETAILS";
        conv.pendingAction = { ...prev, date: undefined };
        const reply = buildMissingSlotMessage(
          conv.language,
          check.validOptions,
          check.reason === "SUNDAY" ? "SUNDAY" : "OUT_OF_WINDOW"
        );
        const sent = await this.emitOutbound(conv, reply, {
          intent: "reprompt_date",
        });
        await this.store.updateConversation(conv);
        return {
          conversationId: conv.id,
          messages: [{ text: sent }],
          state: conv.state,
          outcome: conv.outcome,
        };
      }
      resolvedDate = check.dateIso ?? undefined;
    } else if (slots.day_offset !== null && slots.day_offset !== undefined) {
      const check = resolveDayOffset(slots.day_offset, now);
      if (!check.valid) {
        conv.state = "COLLECTING_DETAILS";
        conv.pendingAction = { ...prev, date: undefined };
        const reply = buildMissingSlotMessage(
          conv.language,
          check.validOptions,
          check.reason === "SUNDAY" ? "SUNDAY" : "OUT_OF_WINDOW"
        );
        const sent = await this.emitOutbound(conv, reply, {
          intent: "reprompt_date",
        });
        await this.store.updateConversation(conv);
        return {
          conversationId: conv.id,
          messages: [{ text: sent }],
          state: conv.state,
          outcome: conv.outcome,
        };
      }
      resolvedDate = check.dateIso ?? undefined;
      resolvedOffset = slots.day_offset;
    }

    const resolvedSlot = slots.slot ?? prev.slot;

    conv.pendingAction = {
      action: "reattempt",
      date: resolvedDate,
      day_offset: resolvedOffset,
      slot: resolvedSlot,
      note: "Confirmed by customer via chat",
    };

    if (!resolvedDate || !resolvedSlot) {
      conv.state = "COLLECTING_DETAILS";
      const reply =
        resolvedDate && !resolvedSlot
          ? buildAskSlotOnlyMessage(conv.language, resolvedDate)
          : !resolvedDate && resolvedSlot
            ? buildAskDateOnlyMessage(
                conv.language,
                resolvedSlot,
                getValidReattemptDates(now)
              )
            : buildMissingSlotMessage(
                conv.language,
                getValidReattemptDates(now),
                "MISSING"
              );
      const sent = await this.emitOutbound(conv, reply, {
        intent: "ask_missing_slot",
      });
      await this.store.updateConversation(conv);
      return {
        conversationId: conv.id,
        messages: [{ text: sent }],
        state: conv.state,
        outcome: conv.outcome,
      };
    }

    conv.state = "AWAITING_CONFIRMATION";
    const reply = buildConfirmReattempt(
      conv.language,
      resolvedDate,
      resolvedSlot
    );
    const sent = await this.emitOutbound(conv, reply, {
      intent: "confirm_reattempt",
    });
    await this.store.updateConversation(conv);
    return {
      conversationId: conv.id,
      messages: [{ text: sent }],
      state: conv.state,
      outcome: conv.outcome,
    };
  }

  private async handleAddressInput(
    conv: StoredConversation,
    slots: {
      line1?: string | null;
      landmark?: string | null;
      city?: string | null;
      pincode?: string | null;
    },
    confidence: number
  ): Promise<AgentTurnOutput> {
    const prev: PendingActionDraft =
      conv.pendingAction?.action === "address_update"
        ? conv.pendingAction
        : { action: "address_update" };

    const line1 = slots.line1?.trim() || prev.line1;
    const landmark = slots.landmark?.trim() || prev.landmark;
    const city = slots.city?.trim() || prev.city || conv.shipment.address.city;
    const pincode = slots.pincode?.replace(/\s+/g, "").trim() || prev.pincode;
    let pincodeVerified =
      slots.pincode ? false : Boolean(prev.pincode_verified);

    // Validate pincode whenever newly provided or not yet verified
    if (pincode && !pincodeVerified) {
      const originalPincode = conv.shipment.address.pincode;
      let valStatus: "serviceable" | "unserviceable" | "invalid_format" | "unavailable";
      let valReason: string | null = null;
      let tmsHttpStatus: number | null = null;
      let cached = false;
      const validatedAt = this.nowFn().toISOString();

      if (this.tools.validatePincodeDetailed) {
        const rec = await this.tools.validatePincodeDetailed(
          pincode,
          originalPincode
        );
        valStatus = rec.status;
        valReason = rec.reason;
        tmsHttpStatus = rec.tmsHttpStatus;
        cached = rec.cached;
      } else if (!/^[1-9]\d{5}$/.test(pincode)) {
        valStatus = "invalid_format";
        valReason = /[^\d]/.test(pincode) ? "NON_NUMERIC_PINCODE" : "INVALID_LENGTH";
      } else {
        try {
          const check = await this.tools.validatePincode(pincode);
          valStatus = !check.valid
            ? "invalid_format"
            : check.serviceable
              ? "serviceable"
              : "unserviceable";
          valReason =
            valStatus === "serviceable"
              ? null
              : valStatus === "invalid_format"
                ? "BAD_PINCODE"
                : "NOT_SERVICEABLE";
          tmsHttpStatus = 200;
        } catch (err) {
          valStatus = "unavailable";
          valReason =
            err instanceof Error ? err.message : "SERVICEABILITY_UNAVAILABLE";
        }
      }

      if (valStatus !== "serviceable") {
        const rejectedPin = pincode;
        conv.pendingAction = {
          action: "address_update",
          line1,
          landmark,
          city,
          pincode: undefined,
          pincode_verified: false,
        };
        conv.state = "COLLECTING_DETAILS";
        const msgMode =
          valStatus === "unavailable"
            ? "unavailable"
            : valStatus === "unserviceable"
              ? "unserviceable"
              : "format";
        const intentName =
          valStatus === "unavailable"
            ? "pincode_validation_unavailable"
            : valStatus === "unserviceable"
              ? "reject_pincode_serviceability"
              : "reject_pincode_format";
        const eventType =
          valStatus === "unavailable"
            ? "PINCODE_VALIDATION_UNAVAILABLE"
            : "PINCODE_REJECTED";

        const reply = buildInvalidPincodeMessage(
          conv.language,
          rejectedPin,
          msgMode
        );
        const sent = await this.emitOutbound(conv, reply, {
          intent: intentName,
        });
        await this.store.recordOutcome({
          conversationId: conv.id,
          awb: conv.awb,
          action: "address_update",
          structuredPayload: {
            original_pincode: originalPincode,
            rejected_pincode: rejectedPin,
            validation_result: valStatus,
            tms_http_status: tmsHttpStatus,
            validated_at: validatedAt,
          },
          confirmedByCustomer: false,
          validationStatus: "rejected",
          rejectionReason: valReason ?? valStatus,
          confidence,
        });
        await this.store.recordEvent({
          awb: conv.awb,
          source: "agent",
          eventType,
          detailMasked:
            valStatus === "unavailable"
              ? `Serviceability check unavailable for ${rejectedPin} (${valReason ?? "timeout"})`
              : valStatus === "unserviceable"
                ? `Unserviceable pincode ${rejectedPin} (from ${originalPincode})`
                : `Invalid pincode format ${rejectedPin} (${valReason ?? "BAD_PINCODE"})`,
          metadata: {
            original_pincode: originalPincode,
            proposed_pincode: rejectedPin,
            validation_result: valStatus,
            reason: valReason,
            tms_http_status: tmsHttpStatus,
            validated_at: validatedAt,
            cached,
          },
        });
        await this.store.updateConversation(conv);
        return {
          conversationId: conv.id,
          messages: [{ text: sent }],
          state: conv.state,
          outcome: conv.outcome,
        };
      }

      pincodeVerified = true;
      await this.store.recordEvent({
        awb: conv.awb,
        source: "tms",
        eventType: "PINCODE_VERIFIED",
        detailMasked: `Serviceable pincode ${pincode} verified (from ${originalPincode})`,
        metadata: {
          original_pincode: originalPincode,
          proposed_pincode: pincode,
          validation_result: "serviceable",
          tms_http_status: tmsHttpStatus,
          validated_at: validatedAt,
          cached,
        },
      });
    }

    conv.pendingAction = {
      action: "address_update",
      line1,
      landmark,
      city,
      pincode,
      pincode_verified: pincodeVerified,
    };

    const completeness = validateAddressCompleteness({
      line1,
      landmark,
      pincode,
      pincodeVerified,
    });
    const missing = completeness.missing;

    if (missing.length > 0) {
      conv.state = "COLLECTING_DETAILS";
      const reply = buildMissingAddressMessage(conv.language, missing);
      const sent = await this.emitOutbound(conv, reply, {
        intent: "ask_missing_address",
      });
      await this.store.updateConversation(conv);
      return {
        conversationId: conv.id,
        messages: [{ text: sent }],
        state: conv.state,
        outcome: conv.outcome,
      };
    }

    conv.state = "AWAITING_CONFIRMATION";
    const reply = buildConfirmAddress(conv.language, line1!, landmark!, pincode!);
    const sent = await this.emitOutbound(conv, reply, {
      intent: "confirm_address",
    });
    await this.store.updateConversation(conv);
    return {
      conversationId: conv.id,
      messages: [{ text: sent }],
      state: conv.state,
      outcome: conv.outcome,
    };
  }

  private async proposePrepaid(conv: StoredConversation): Promise<AgentTurnOutput> {
    conv.pendingAction = { action: "prepaid" };
    conv.state = "AWAITING_CONFIRMATION";
    const reply = buildConfirmPrepaid(conv.language, conv.shipment.codAmount);
    const sent = await this.emitOutbound(conv, reply, {
      intent: "confirm_prepaid",
    });
    await this.store.updateConversation(conv);
    return {
      conversationId: conv.id,
      messages: [{ text: sent }],
      state: conv.state,
      outcome: conv.outcome,
    };
  }

  private async proposeRto(
    conv: StoredConversation,
    reason: string
  ): Promise<AgentTurnOutput> {
    conv.pendingAction = { action: "rto", reason };
    conv.state = "AWAITING_CONFIRMATION";
    const reply = buildConfirmRto(conv.language, conv.awb);
    const sent = await this.emitOutbound(conv, reply, { intent: "confirm_rto" });
    await this.store.updateConversation(conv);
    return {
      conversationId: conv.id,
      messages: [{ text: sent }],
      state: conv.state,
      outcome: conv.outcome,
    };
  }

  private async promptForReasonSpecificDetails(
    conv: StoredConversation,
    now: Date
  ): Promise<AgentTurnOutput> {
    conv.state = "COLLECTING_DETAILS";
    let reply: string;

    switch (conv.shipment.reasonCode) {
      case "ADDRESS_ISSUE":
        reply = buildMissingAddressMessage(conv.language, [
          "house/flat number and street",
          "nearby landmark",
          "6-digit pincode",
        ]);
        break;
      case "COD_NOT_READY":
        reply = buildConfirmPrepaid(conv.language, conv.shipment.codAmount);
        conv.pendingAction = { action: "prepaid" };
        conv.state = "AWAITING_CONFIRMATION";
        break;
      case "CUSTOMER_REFUSED":
        reply = buildOpeningMessage({
          reasonCode: "CUSTOMER_REFUSED",
          language: conv.language,
          brand: conv.shipment.brand,
          awb: conv.awb,
          codAmount: conv.shipment.codAmount,
          itemName: conv.shipment.items[0]?.name ?? "order",
        });
        break;
      default:
        reply = buildMissingSlotMessage(
          conv.language,
          getValidReattemptDates(now),
          "MISSING"
        );
    }

    const sent = await this.emitOutbound(conv, reply, { intent: "follow_up" });
    await this.store.updateConversation(conv);
    return {
      conversationId: conv.id,
      messages: [{ text: sent }],
      state: conv.state,
      outcome: conv.outcome,
    };
  }

  private async executeConfirmedPendingAction(
    conv: StoredConversation,
    confidence: number
  ): Promise<AgentTurnOutput> {
    const action = conv.pendingAction!;
    conv.state = "EXECUTING_TMS";
    await this.store.updateConversation(conv);

    try {
      if (action.action === "reattempt" && action.date && action.slot) {
        const res = await this.tools.scheduleReattempt({
          awb: conv.awb,
          date: action.date,
          slot: action.slot,
          note: action.note ?? "Customer confirmed via chat",
          conversationId: conv.id,
          now: this.nowFn(),
        });

        conv.state = "RESOLVED";
        conv.outcome = "reattempt";
        conv.resolvedAt = this.nowFn().toISOString();
        conv.pendingAction = null;

        const reply = buildVerifiedSuccess(conv.language, "reattempt", {
          date: action.date,
          slot: action.slot,
        });
        const sent = await this.emitOutbound(conv, reply, {
          intent: "reattempt_verified",
        });
        await this.store.recordOutcome({
          conversationId: conv.id,
          awb: conv.awb,
          action: "reattempt",
          structuredPayload: {
            date: action.date,
            slot: action.slot,
            day_offset: action.day_offset ?? null,
            idempotency_key: res.idempotencyKey,
            verified_via_readback: res.verifiedViaReadback,
          },
          confirmedByCustomer: true,
          validationStatus: "valid",
          confidence,
        });
        await this.store.recordEvent({
          awb: conv.awb,
          source: "tms",
          eventType: "REATTEMPT_SCHEDULED",
          detailMasked: `${action.date} ${action.slot}`,
          metadata: {
            idempotency_key: res.idempotencyKey,
            deduplicated: res.deduplicated,
            verified_via_readback: res.verifiedViaReadback,
          },
          dedupeKey: `agent:${res.idempotencyKey}`,
        });
        await this.store.updateConversation(conv);
        return {
          conversationId: conv.id,
          messages: [{ text: sent }],
          state: conv.state,
          outcome: conv.outcome,
        };
      }

      if (
        action.action === "address_update" &&
        action.line1 &&
        action.landmark &&
        action.pincode &&
        action.pincode_verified
      ) {
        const res = await this.tools.updateAddress({
          awb: conv.awb,
          line1: action.line1,
          landmark: action.landmark,
          city: action.city ?? conv.shipment.address.city,
          pincode: action.pincode,
          conversationId: conv.id,
        });

        conv.state = "RESOLVED";
        conv.outcome = "address_update";
        conv.resolvedAt = this.nowFn().toISOString();
        conv.pendingAction = null;

        const reply = buildVerifiedSuccess(conv.language, "address_update", {
          pincode: action.pincode,
        });
        const sent = await this.emitOutbound(conv, reply, {
          intent: "address_verified",
        });
        await this.store.recordOutcome({
          conversationId: conv.id,
          awb: conv.awb,
          action: "address_update",
          structuredPayload: {
            line1: action.line1,
            landmark: action.landmark,
            city: action.city ?? conv.shipment.address.city,
            pincode: action.pincode,
            idempotency_key: res.idempotencyKey,
            verified_via_readback: res.verifiedViaReadback,
          },
          confirmedByCustomer: true,
          validationStatus: "valid",
          confidence,
        });
        await this.store.recordEvent({
          awb: conv.awb,
          source: "tms",
          eventType: "ADDRESS_UPDATED",
          detailMasked: `Updated address pincode ${action.pincode}`,
          metadata: {
            idempotency_key: res.idempotencyKey,
            verified_via_readback: res.verifiedViaReadback,
          },
          dedupeKey: `agent:${res.idempotencyKey}`,
        });
        await this.store.updateConversation(conv);
        return {
          conversationId: conv.id,
          messages: [{ text: sent }],
          state: conv.state,
          outcome: conv.outcome,
        };
      }

      if (action.action === "prepaid") {
        const res = await this.tools.convertToPrepaid({
          awb: conv.awb,
          conversationId: conv.id,
        });

        conv.state = "RESOLVED";
        conv.outcome = "prepaid";
        conv.resolvedAt = this.nowFn().toISOString();
        conv.pendingAction = null;

        const reply = buildVerifiedSuccess(conv.language, "prepaid", {
          paymentLink: res.snapshot.payment_link ?? null,
        });
        const sent = await this.emitOutbound(conv, reply, {
          intent: "prepaid_verified",
        });
        await this.store.recordOutcome({
          conversationId: conv.id,
          awb: conv.awb,
          action: "prepaid",
          structuredPayload: {
            payment_mode: res.snapshot.payment_mode,
            payment_link: res.snapshot.payment_link ?? null,
            idempotency_key: res.idempotencyKey,
          },
          confirmedByCustomer: true,
          validationStatus: "valid",
          confidence,
        });
        await this.store.recordEvent({
          awb: conv.awb,
          source: "tms",
          eventType: "PAYMENT_LINK_SENT",
          detailMasked: "Switched to PREPAID_PENDING and sent link",
          dedupeKey: `agent:${res.idempotencyKey}`,
        });
        await this.store.updateConversation(conv);
        return {
          conversationId: conv.id,
          messages: [{ text: sent }],
          state: conv.state,
          outcome: conv.outcome,
        };
      }

      if (action.action === "rto") {
        const res = await this.tools.confirmRTO({
          awb: conv.awb,
          reason: action.reason ?? "Customer refused delivery",
          conversationId: conv.id,
        });

        conv.state = "RESOLVED";
        conv.outcome = "rto";
        conv.resolvedAt = this.nowFn().toISOString();
        conv.pendingAction = null;

        const reply = buildVerifiedSuccess(conv.language, "rto", {
          awb: conv.awb,
        });
        const sent = await this.emitOutbound(conv, reply, {
          intent: "rto_verified",
        });
        await this.store.recordOutcome({
          conversationId: conv.id,
          awb: conv.awb,
          action: "rto",
          structuredPayload: {
            reason: action.reason ?? "Customer refused delivery",
            idempotency_key: res.idempotencyKey,
          },
          confirmedByCustomer: true,
          validationStatus: "valid",
          confidence,
        });
        await this.store.recordEvent({
          awb: conv.awb,
          source: "tms",
          eventType: "RTO_CONFIRMED",
          detailMasked: "Customer confirmed return to origin",
          dedupeKey: `agent:${res.idempotencyKey}`,
        });
        await this.store.updateConversation(conv);
        return {
          conversationId: conv.id,
          messages: [{ text: sent }],
          state: conv.state,
          outcome: conv.outcome,
        };
      }

      throw new Error(`Incomplete pending action: ${action.action}`);
    } catch (err) {
      // Never claim success when TMS write-back failed or remained uncertain!
      conv.state = "ESCALATED_OPS";
      conv.outcome = "escalated";
      conv.needsHuman = true;
      await this.store.recordEvent({
        awb: conv.awb,
        source: "agent",
        eventType: "TMS_WRITEBACK_ESCALATED",
        detailMasked:
          err instanceof Error ? err.message : "Write-back verification failed",
      });
      await this.store.updateConversation(conv);

      const fallbackMsg =
        conv.language === "hinglish"
          ? "Maaf kijiye, abhi system update confirm nahi ho paaya. Humari ops team isey jaldi resolve karke aapse sampark karegi."
          : conv.language === "hi"
            ? "क्षमा करें, अभी सिस्टम अपडेट की पुष्टि नहीं हो पाई। हमारी ऑप्स टीम इसे तुरंत देखकर आपसे संपर्क करेगी।"
            : conv.language === "ta"
              ? "மன்னிக்கவும், இப்போது சிஸ்டம் புதுப்பிப்பை உறுதிப்படுத்த முடியவில்லை. எங்கள் குழு விரைவில் உங்களைத் தொடர்பு கொள்ளும்."
              : "Sorry, I couldn't confirm the update with our delivery system right now. I've flagged this for our ops team to complete and follow up with you.";

      const sent = await this.emitOutbound(conv, fallbackMsg, {
        intent: "escalated_write_error",
      });
      return {
        conversationId: conv.id,
        messages: [{ text: sent }],
        state: conv.state,
        outcome: conv.outcome,
      };
    }
  }
}
