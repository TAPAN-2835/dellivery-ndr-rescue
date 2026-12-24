/**
 * False-positive-safe opt-out detector.
 *
 * Explicitly avoids known dataset false positives:
 * - "You people are useless idiots, stop wasting my time" (abuse, NOT opt-out)
 * - "Sorry phone band tha. kal dopahar ko bhej do" (reattempt, NOT opt-out)
 *
 * Matches genuine opt-outs:
 * - Exact standalone "STOP" / "UNSUBSCRIBE" / "OPT OUT"
 * - Explicit stop-messaging requests in English, Hinglish, Hindi, and Tamil
 */

const EXACT_OPT_OUT_RE =
  /^(?:stop|stop\s+it\s+now|unsubscribe|opt[\s-]?out|dnd|स्टॉप|रुकें|रोको|बंद\s*करो|நிறுத்து|நிறுத்துங்கள்|niruthu|niruthunga)[.!?\s]*$/i;

const EXPLICIT_OPT_OUT_PHRASES: RegExp[] = [
  /\bstop\s+(?:messaging|messages|texting|sending|contacting|sms|whatsapp)\b/i,
  /\b(?:don'?t|do\s+not)\s+(?:message|text|contact|send\s+(?:me\s+)?messages?)\b/i,
  /\b(?:remove|unsubscribe)\s+(?:me|my\s+number)\b/i,
  /\bstop\s+bhejna\s+band\s+karo\b/i,
  /\b(?:bhejna|message|msg|sms|whatsapp)\s+band\s+kar(?:o|do|de|dijiye)\b/i,
  /\b(?:message|msg|sms|whatsapp)\s+mat\s+bhej(?:o|na|iye)\b/i,
  /\b(?:band\s+karo\s+(?:message|msg|bhejna))\b/i,
  /\b(?:message|msg|sms|whatsapp)\s+anuppa(?:dhe|dheenga|\s+vendaam|\s+vendam)\b/i,
  /\b(?:anuppa\s+vendaam|anuppadheenga)\b/i,
  /(?:मैसेज|संदेश|व्हाट्सएप|संपर्क)\s*(?:मत\s*भेज|मत\s*कर|बंद\s*कर)/,
  /(?:மெசேஜ்|செய்தி|தகவல்|அழைப்பு)\s*(?:அனுப்ப\s*வேண்டாம்|வேண்டாம்|நிறுத்து)/,
];

const FALSE_POSITIVE_GUARDS: RegExp[] = [
  /\bstop\s+wasting\s+my\s+time\b/i,
  /\bphone\s+band\s+tha\b/i,
  /\bmobile\s+band\s+tha\b/i,
  /\bnetwork\s+band\s+tha\b/i,
];

export function detectExplicitOptOut(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;

  if (EXACT_OPT_OUT_RE.test(trimmed)) {
    return true;
  }

  // If the entire utterance matches a known explicit opt-out phrase, honor it
  for (const re of EXPLICIT_OPT_OUT_PHRASES) {
    if (re.test(trimmed)) {
      return true;
    }
  }

  // Explicit no-op check documenting known false-positive idioms
  for (const guard of FALSE_POSITIVE_GUARDS) {
    if (guard.test(trimmed)) {
      return false;
    }
  }

  return false;
}
