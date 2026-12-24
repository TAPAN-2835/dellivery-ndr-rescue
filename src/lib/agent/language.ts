import type { SupportedLanguage } from "@/lib/schemas/ndr";

export type DetectedScript = "latin" | "devanagari" | "tamil" | "mixed";

export interface LanguageDetectionResult {
  language: SupportedLanguage;
  script: DetectedScript;
  isTransliterated: boolean;
  isMixed: boolean;
  /** True for short neutral replies ("OK", "400021", "STOP") that should preserve current script. */
  isScriptNeutral: boolean;
}

const DEVANAGARI_RE = /[\u0900-\u097f]/g;
const TAMIL_RE = /[\u0b80-\u0bff]/g;
const LATIN_WORD_RE = /[a-zA-Z]{2,}/g;

const HINGLISH_MARKERS =
  /\b(?:kal|parso|aaj|subah|dopahar|shaam|shaam|haan|ha+n|nahi|nahin|bhej|bhejo|bhejna|chahiye|kya|mera|meri|aap|aapka|bhaiya|mein|ghar|paas|sahi|theek|thik|karo|kardo|kar\s+do|dijiye|wapas|le\s+jao|bekaar|pagal|pareshan|dimaag|chhoot|kaun|jeeta|accha|batao|abhi|karta|hoon|hun|tha|thi|hai|hain|galat|pata|band|mat|pehle|phir|lunga|dunga)\b/i;

const TANGLISH_MARKERS =
  /\b(?:naalai|naalaikku|nalai|marunaal|inniku|indru|kaalai|kalai|madhiyam|madiyam|maalai|malai|vendaam|vendam|venum|vendum|sari|saringa|aama|aam|mugavari|anuppunga|anuppu|anuppadhe|anuppadheenga|varunga|panam|illai|illa|thallubadi|niruthu|thollai|rattu|thiruppi)\b/i;

const NEUTRAL_REPLY_RE =
  /^(?:[\d\s,.-]+|ok(?:ay)?|stop|dnd|yes|no|hi|hello|thanks?|thank\s+you)[.!?\s]*$/i;

/**
 * Deterministic script-aware language detector that distinguishes:
 * - Hindi Devanagari (`hi`) vs Roman Hindi (`hinglish`)
 * - Tamil native script (`ta`) vs Romanized Tamil (`ta`, isTransliterated=true)
 * - Mixed-language utterances (e.g., "Please deliver कल सुबह")
 * - Script-neutral replies (e.g., "560038", "OK") that should keep existing script
 */
export function detectLanguageAndScript(
  text: string,
  previousLanguage: SupportedLanguage = "en"
): LanguageDetectionResult {
  const trimmed = text.trim();
  if (!trimmed) {
    return {
      language: previousLanguage,
      script:
        previousLanguage === "hi"
          ? "devanagari"
          : previousLanguage === "ta"
            ? "tamil"
            : "latin",
      isTransliterated: previousLanguage === "hinglish",
      isMixed: false,
      isScriptNeutral: true,
    };
  }

  const devaMatches = trimmed.match(DEVANAGARI_RE)?.length ?? 0;
  const tamilMatches = trimmed.match(TAMIL_RE)?.length ?? 0;
  const latinWords = (trimmed.match(LATIN_WORD_RE) ?? []).filter(
    // Ignore technical tokens like AWB codes, ATM, SBI, UPI, COD, RTO, STOP
    (w) => !/^(?:awb|dlv|ndr|sku|upi|cod|rto|atm|sbi|stop|ok|otp|sms)$/i.test(w)
  );
  const hasLatinProse = latinWords.length >= 2;

  // Native Tamil script wins whenever present (including English+Tamil mixed turns)
  if (tamilMatches >= 2) {
    return {
      language: "ta",
      script: hasLatinProse ? "mixed" : "tamil",
      isTransliterated: false,
      isMixed: hasLatinProse,
      isScriptNeutral: false,
    };
  }

  // Native Devanagari script wins whenever present (including English+Hindi mixed turns)
  if (devaMatches >= 2) {
    return {
      language: "hi",
      script: hasLatinProse ? "mixed" : "devanagari",
      isTransliterated: false,
      isMixed: hasLatinProse,
      isScriptNeutral: false,
    };
  }

  // Pure numeric / neutral short inputs keep the customer's established script
  if (NEUTRAL_REPLY_RE.test(trimmed)) {
    return {
      language: previousLanguage,
      script:
        previousLanguage === "hi"
          ? "devanagari"
          : previousLanguage === "ta"
            ? "tamil"
            : "latin",
      isTransliterated: previousLanguage === "hinglish",
      isMixed: false,
      isScriptNeutral: true,
    };
  }

  // Romanized Tamil (Tanglish)
  if (TANGLISH_MARKERS.test(trimmed)) {
    const englishWords = latinWords.filter(
      (w) =>
        /^(?:please|deliver|delivery|order|send|cancel|return|tomorrow|morning|afternoon|evening|address|wrong|house|near|landmark|pincode|pin|yes|correct|sorry|cash|online|pay|link|discount|refund|stop|can|you|the|is|it|my|for|in|at|to)$/i.test(
          w
        )
    );
    return {
      language: "ta",
      script: "latin",
      isTransliterated: true,
      isMixed: englishWords.length > 0,
      isScriptNeutral: false,
    };
  }

  // Romanized Hindi (Hinglish)
  if (HINGLISH_MARKERS.test(trimmed)) {
    const englishWords = latinWords.filter(
      (w) =>
        /^(?:please|deliver|delivery|order|send|cancel|return|tomorrow|morning|afternoon|evening|address|wrong|house|flat|sector|near|landmark|pincode|pin|yes|correct|sorry|cash|online|pay|upi|link|discount|refund|phone|mobile|call|match|score|time|worst|company)$/i.test(
          w
        )
    );
    return {
      language: "hinglish",
      script: "latin",
      isTransliterated: true,
      isMixed: englishWords.length > 0,
      isScriptNeutral: false,
    };
  }

  return {
    language: "en",
    script: "latin",
    isTransliterated: false,
    isMixed: false,
    isScriptNeutral: false,
  };
}

/**
 * Verify that an agent reply actually uses the expected script for native
 * Hindi (`hi` Devanagari) and Tamil (`ta` Tamil script) conversations.
 */
export function hasExpectedOutputScript(
  replyText: string,
  expectedLanguage: SupportedLanguage
): boolean {
  if (!replyText.trim()) return false;
  if (expectedLanguage === "hi") {
    return /[\u0900-\u097f]/.test(replyText);
  }
  if (expectedLanguage === "ta") {
    return /[\u0b80-\u0bff]/.test(replyText);
  }
  // English and Hinglish should remain in Latin script (digits/currency/punctuation allowed)
  return !/[\u0900-\u097f\u0b80-\u0bff]/.test(replyText);
}
