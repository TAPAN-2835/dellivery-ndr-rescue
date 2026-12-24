/**
 * PII masking and prompt-injection hardening helpers.
 * Ensures customer phone numbers and stored addresses never enter LLM prompts
 * or application logs.
 */

const INDIAN_PHONE_REGEX =
  /(?:\+?91[\s\-]?)?(?<!\d)[6-9]\d{4}[\s\-]?\d{5}(?!\d)/g;

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;

export function maskPhonesInText(text: string): string {
  return text.replace(INDIAN_PHONE_REGEX, (match) => {
    const digits = match.replace(/\D/g, "");
    const local = digits.length > 10 ? digits.slice(-10) : digits;
    if (local.length !== 10) return "[PHONE_REDACTED]";
    return `${local.slice(0, 2)}******${local.slice(-2)}`;
  });
}

export function maskEmailsInText(text: string): string {
  return text.replace(EMAIL_REGEX, "[EMAIL_REDACTED]");
}

/**
 * Redact known PII strings (stored shipment address line, customer phone)
 * plus generic phone/email patterns before sending text to Gemini or logs.
 */
export function redactForPrompt(
  text: string,
  knownPii?: { phone?: string; storedAddressLine1?: string }
): string {
  let out = maskPhonesInText(maskEmailsInText(text));

  if (knownPii?.phone) {
    const digits = knownPii.phone.replace(/\D/g, "");
    if (digits.length >= 6) {
      out = out.split(digits).join("[PHONE_REDACTED]");
    }
  }

  if (knownPii?.storedAddressLine1) {
    const addr = knownPii.storedAddressLine1.trim();
    if (addr.length >= 6) {
      const escaped = addr.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      out = out.replace(new RegExp(escaped, "gi"), "[STORED_ADDRESS_REDACTED]");
    }
  }

  return out;
}

/**
 * Redact sensitive strings for persistent audit logs (also masks new addresses
 * when logging non-address turns).
 */
export function redactForLogs(
  text: string,
  knownPii?: { phone?: string; storedAddressLine1?: string; redactAddressHint?: boolean }
): string {
  let out = redactForPrompt(text, knownPii);
  if (knownPii?.redactAddressHint) {
    // Replace flat/house/plot segments conservatively for logs only
    out = out.replace(
      /\b(?:flat|house|plot|apt|apartment|sector|cross|lane)\b[^,\n]{0,40}/gi,
      "[ADDRESS_REDACTED]"
    );
  }
  return out.slice(0, 500);
}

/**
 * Wrap untrusted customer utterances in clear XML-style delimiters and strip
 * control tag spoofing so customer text cannot override system instructions.
 */
export function isolateUntrustedInput(text: string): string {
  const sanitized = text
    .replaceAll("</customer_message>", "")
    .replaceAll("<customer_message>", "")
    .replaceAll("</system_instructions>", "")
    .replaceAll("<system_instructions>", "")
    .trim();
  return `<customer_message>\n${sanitized}\n</customer_message>`;
}
