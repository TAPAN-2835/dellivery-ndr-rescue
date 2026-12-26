import crypto from "node:crypto";
import type { SupportedLanguage } from "@/lib/schemas/ndr";

/**
 * Verify Twilio X-Twilio-Signature (HMAC-SHA1 over URL + sorted POST params).
 * Uses timingSafeEqual to avoid timing side channels.
 */
export function verifyTwilioSignature(params: {
  authToken: string;
  url: string;
  postParams: Record<string, string>;
  signatureHeader: string | null;
}): boolean {
  if (!params.signatureHeader || !params.authToken) return false;
  const sortedKeys = Object.keys(params.postParams).sort();
  let data = params.url;
  for (const k of sortedKeys) {
    data += k + (params.postParams[k] ?? "");
  }
  const expected = crypto
    .createHmac("sha1", params.authToken)
    .update(data, "utf8")
    .digest("base64");

  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(params.signatureHeader.trim(), "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function escapeXml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function twilioVoiceConfig(lang: SupportedLanguage): {
  locale: string;
  sayText: string;
  noInputText: string;
} {
  switch (lang) {
    case "hi":
      return {
        locale: "hi-IN",
        sayText:
          "नमस्ते, यह Dellivery की ओर से आपकी लंबित डिलीवरी के लिए कॉल है। पुनः डिलीवरी शेड्यूल करने के लिए 1 दबाएं। ऑनलाइन प्रीपेड लिंक के लिए 2 दबाएं। ऑर्डर वापस करने के लिए 3 दबाएं। संदेश बंद करने के लिए 9 दबाएं।",
        noInputText: "हमें कोई उत्तर नहीं मिला। हमारी सहायता टीम आपसे संपर्क करेगी। धन्यवाद।",
      };
    case "ta":
      return {
        locale: "ta-IN",
        sayText:
          "வணக்கம், இது Dellivery-இல் இருந்து உங்கள் நிலுவையிலுள்ள டெலிவரிக்கான அழைப்பு. மறு டெலிவரிக்கு 1-ஐ அழுத்தவும். ஆன்லைன் கட்டண இணைப்பிற்கு 2-ஐ அழுத்தவும். ஆர்டரை திருப்பி அனுப்ப 3-ஐ அழுத்தவும். நிறுத்த 9-ஐ அழுத்தவும்.",
        noInputText: "பதில் கிடைக்கவில்லை. எங்கள் குழு உங்களைத் தொடர்பு கொள்ளும். நன்றி.",
      };
    case "hinglish":
      return {
        locale: "en-IN",
        sayText:
          "Namaste, yeh Dellivery se aapki pending delivery ke liye call hai. Dobara delivery schedule karne ke liye 1 dabayein. Online prepaid link ke liye 2 dabayein. Return ke liye 3 dabayein. Band karne ke liye 9 dabayein.",
        noInputText: "Koi input nahi mila. Hamari ops team aapse sampark karegi. Dhanyavaad.",
      };
    default:
      return {
        locale: "en-IN",
        sayText:
          "Hello, this is Dellivery calling about your pending delivery. Press 1 to request a re-attempt. Press 2 to receive a prepaid payment link. Press 3 to request a return. Press 9 to opt out of further outreach.",
        noInputText: "We did not receive a response. Our operations team will follow up. Thank you.",
      };
  }
}

/**
 * Generate safe, multilingual Twilio Programmable Voice TwiML with DTMF & speech gather.
 * Note: TwiML intentionally does not read out full street addresses or phone numbers.
 */
export function buildRecoveryTwiml(params: {
  language: SupportedLanguage;
  gatherUrl: string;
}): string {
  const cfg = twilioVoiceConfig(params.language);
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<Response>`,
    `  <Gather input="dtmf speech" numDigits="1" timeout="7" language="${cfg.locale}" action="${escapeXml(params.gatherUrl)}" method="POST">`,
    `    <Say language="${cfg.locale}">${escapeXml(cfg.sayText)}</Say>`,
    `  </Gather>`,
    `  <Say language="${cfg.locale}">${escapeXml(cfg.noInputText)}</Say>`,
    `  <Hangup/>`,
    `</Response>`,
  ].join("\n");
}

export function buildClosingTwiml(
  language: SupportedLanguage,
  intent: string
): string {
  const locale = twilioVoiceConfig(language).locale;
  const text =
    intent === "opt_out"
      ? language === "hi"
        ? "आपको आगे कोई संदेश या कॉल नहीं भेजा जाएगा। धन्यवाद।"
        : language === "ta"
          ? "இனி உங்களுக்கு அழைப்பு அல்லது செய்தி வராது. நன்றி."
          : "You have been opted out. We will not contact you again. Thank you."
      : intent === "invalid_or_ambiguous"
        ? language === "hi"
          ? "हम आपका उत्तर स्पष्ट नहीं समझ पाए। हमारी ऑप्स टीम आपसे संपर्क करेगी। धन्यवाद।"
          : language === "ta"
            ? "உங்கள் பதில் தெளிவாக இல்லை. எங்கள் குழு உங்களைத் தொடர்பு கொள்ளும். நன்றி."
            : "We could not clearly understand your choice. No changes were made, and our ops team will follow up. Thank you."
        : language === "hi"
          ? "धन्यवाद। हमने आपकी पसंद दर्ज कर ली है और पुष्टि के लिए चैट संदेश भेज रहे हैं।"
          : language === "ta"
            ? "நன்றி. உங்கள் விருப்பம் பதிவு செய்யப்பட்டது. உறுதிப்படுத்த செய்தி அனுப்பப்படும்."
            : "Thank you. Your preference has been noted and we will confirm in chat before updating your order.";

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<Response>`,
    `  <Say language="${locale}">${escapeXml(text)}</Say>`,
    `  <Hangup/>`,
    `</Response>`,
  ].join("\n");
}
