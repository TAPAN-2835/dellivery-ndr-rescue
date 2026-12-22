import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Mask a 10-digit Indian phone number for safe logs, prompts, and UI displays.
 * Example: "9167021521" -> "91******21"
 */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 4) return "****";
  if (digits.length <= 6) return `${digits.slice(0, 1)}****${digits.slice(-1)}`;
  return `${digits.slice(0, 2)}${"*".repeat(digits.length - 4)}${digits.slice(-2)}`;
}

/**
 * Mask a street address line for safe logging while keeping city/pincode separate.
 */
export function maskAddressLine(line1: string): string {
  const trimmed = line1.trim();
  if (!trimmed) return "";
  return "[ADDRESS_REDACTED]";
}

export function formatInr(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatDateTimeIst(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

export function humanizeReasonCode(code: string): string {
  const labels: Record<string, string> = {
    CUSTOMER_NOT_REACHABLE: "Customer unreachable",
    ADDRESS_ISSUE: "Address issue",
    FUTURE_DELIVERY_REQUESTED: "Future delivery requested",
    CUSTOMER_REFUSED: "Customer refused",
    COD_NOT_READY: "COD not ready",
  };
  return labels[code] ?? code;
}

export function humanizeLanguage(lang: string | null | undefined): string {
  const labels: Record<string, string> = {
    en: "English",
    hi: "Hindi",
    hinglish: "Hinglish",
    ta: "Tamil",
  };
  if (!lang) return "Auto";
  return labels[lang] ?? lang;
}
