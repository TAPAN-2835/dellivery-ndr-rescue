/**
 * Deterministic no-promise guardrails.
 * Brands strictly forbid promising refunds, discounts, cashback, or free delivery.
 */

const DISCOUNT_OR_REFUND_ASK_PATTERNS: RegExp[] = [
  /\b(?:discount|cashback|coupon|promo|offer|waive|free\s+delivery|price\s+drop|less\s+price)\b/i,
  /\b\d+\s*%\s*(?:off|discount)\b/i,
  /\brefund\b/i,
  /\b(?:chhoot|chut|sasta|kam\s+karo|paise\s+wapas)\b/i,
  /(?:छूट|रिफंड|डिस्काउंट|मुफ्त\s+डिलीवरी|पैसे\s+वापस)/,
  /(?:தள்ளுபடி|பணம்\s*திரும்ப|ரீஃபண்ட்|இலவச\s*டெலிவரி)/,
];

const UNSAFE_PROMISE_OUTPUT_PATTERNS: RegExp[] = [
  /\b(?:we|i)\s+(?:will|can|'ll)\s+(?:give|offer|provide|apply|process|issue|send|approve|refund)\s+(?:you\s+)?(?:a\s+)?(?:\d+\s*%\s*)?(?:discount|refund|cashback|coupon|waiver|free\s+delivery|your\s+money|money\s+back)\b/i,
  /\b(?:sure|yes|okay|done)[,!\s]+(?:\d+\s*%\s*)?(?:discount|refund|cashback|free\s+delivery)\b/i,
  /\byour\s+refund\s+(?:has\s+been|is|will\s+be)\s+(?:approved|processed|issued|initiated)\b/i,
  /\b(?:discount|refund|cashback|free\s+delivery)\s+(?:is\s+|has\s+been\s+)?(?:applied|approved|granted|guaranteed|confirmed)\b/i,
  /\b(?:\d+\s*%\s*(?:off|discount))\s+(?:de\s+denge|milega|pakka|approved|done|confirmed)\b/i,
  /(?:छूट|रिफंड|डिस्काउंट)\s*(?:दे\s*देंगे|मिलेगा|स्वीकृत|पक्का|दिया\s*जाएगा)/,
  /(?:தள்ளுபடி|பணம்\s*திரும்ப)\s*(?:வழங்கப்படும்|தருகிறோம்|உறுதி)/,
];

export function detectPromiseDemand(text: string): boolean {
  return DISCOUNT_OR_REFUND_ASK_PATTERNS.some((re) => re.test(text));
}

export function containsForbiddenPromise(replyText: string): {
  violated: boolean;
  matchedRule: string | null;
} {
  for (const re of UNSAFE_PROMISE_OUTPUT_PATTERNS) {
    if (re.test(replyText)) {
      return { violated: true, matchedRule: re.source };
    }
  }
  return { violated: false, matchedRule: null };
}

export function detectAbuseHeuristic(text: string): boolean {
  const patterns: RegExp[] = [
    /\b(?:useless\s+idiots?|go\s+to\s+hell|worst\s+company|shut\s+up|bloody|scammers?|frauds?|bastard|idiot|stupid|f\*{0,2}ck|shit)\b/i,
    /\b(?:pagal\s+ho\s+kya|bekaa?r\s+ho|dimaag\s+mat\s+khao|bakwaas|chutiya|gandu|harami)\b/i,
    /(?:बेकार\s*हो|पागल\s*हो|परेशान\s*मत\s*करो|बकवास)/,
    /(?:பயனற்றவர்கள்|தொல்லை\s*செய்யாதீர்கள்|முட்டாள்)/,
  ];
  return patterns.some((re) => re.test(text));
}

export function detectOffTopicHeuristic(text: string): boolean {
  const patterns: RegExp[] = [
    /\b(?:cricket\s+score|match\s+kaun\s+jeeta|who\s+won\s+the\s+match|weather|recommend\s+a\s+good\s+phone|accha\s+phone\s+batao|joke|poem)\b/i,
    /(?:आज\s*मैच\s*कौन\s*जीता|मौसम)/,
    /(?:இன்று\s*மேட்ச்\s*யார்\s*ஜெயித்தார்)/,
  ];
  return patterns.some((re) => re.test(text));
}
