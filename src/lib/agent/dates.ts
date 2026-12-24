/**
 * IST (Asia/Kolkata, UTC+5:30) date resolution and validation for re-attempts.
 * Business rule: today through today + 3 days (IST), no Sundays.
 */

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function toIstDateUtcMidnight(now: Date = new Date()): Date {
  const shifted = new Date(now.getTime() + IST_OFFSET_MS);
  return new Date(
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate())
  );
}

export function formatIsoDate(dateUtc: Date): string {
  return dateUtc.toISOString().slice(0, 10);
}

export function getTodayIstIso(now: Date = new Date()): string {
  return formatIsoDate(toIstDateUtcMidnight(now));
}

export function addDaysIso(baseIso: string, offsetDays: number): string {
  const [y, m, d] = baseIso.split("-").map(Number);
  const dt = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
  dt.setUTCDate(dt.getUTCDate() + offsetDays);
  return formatIsoDate(dt);
}

export function isSundayIso(dateIso: string): boolean {
  const [y, m, d] = dateIso.split("-").map(Number);
  const dt = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
  return dt.getUTCDay() === 0;
}

export function getValidReattemptDates(now: Date = new Date()): string[] {
  const today = getTodayIstIso(now);
  const valid: string[] = [];
  for (let offset = 0; offset <= 3; offset++) {
    const candidate = addDaysIso(today, offset);
    if (!isSundayIso(candidate)) {
      valid.push(candidate);
    }
  }
  return valid;
}

export interface DateValidationResult {
  valid: boolean;
  dateIso: string | null;
  reason?: "INVALID_FORMAT" | "OUT_OF_WINDOW" | "SUNDAY";
  validOptions: string[];
}

export function validateReattemptDate(
  dateIso: string,
  now: Date = new Date()
): DateValidationResult {
  const validOptions = getValidReattemptDates(now);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) {
    return { valid: false, dateIso: null, reason: "INVALID_FORMAT", validOptions };
  }

  const today = getTodayIstIso(now);
  const maxDate = addDaysIso(today, 3);

  if (dateIso < today || dateIso > maxDate) {
    return { valid: false, dateIso, reason: "OUT_OF_WINDOW", validOptions };
  }

  if (isSundayIso(dateIso)) {
    return { valid: false, dateIso, reason: "SUNDAY", validOptions };
  }

  return { valid: true, dateIso, validOptions };
}

export function resolveDayOffset(
  dayOffset: number,
  now: Date = new Date()
): DateValidationResult {
  const today = getTodayIstIso(now);
  const target = addDaysIso(today, dayOffset);
  return validateReattemptDate(target, now);
}
