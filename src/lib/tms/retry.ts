export const RETRYABLE_HTTP_STATUSES = new Set([429, 500, 502, 503, 504]);

export function isRetryableStatus(status: number): boolean {
  return RETRYABLE_HTTP_STATUSES.has(status);
}

/**
 * Parse HTTP Retry-After header (delta-seconds or HTTP-date) into milliseconds.
 */
export function parseRetryAfterMs(
  headerValue: string | null | undefined,
  nowMs = Date.now(),
  maxMs = 60_000
): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;

  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (!Number.isFinite(seconds) || seconds < 0) return null;
    return Math.min(maxMs, Math.round(seconds * 1000));
  }

  const parsedDate = Date.parse(trimmed);
  if (Number.isNaN(parsedDate)) return null;
  return Math.min(maxMs, Math.max(0, parsedDate - nowMs));
}

export interface BackoffOptions {
  attempt: number; // 1-indexed failed attempt count
  baseDelayMs?: number;
  maxDelayMs?: number;
  retryAfterMs?: number | null;
  jitterFn?: () => number; // returns [0, 1)
}

/**
 * Exponential backoff with equal jitter so retries spread smoothly.
 * Respects Retry-After when present.
 */
export function computeBackoffMs(opts: BackoffOptions): number {
  const base = opts.baseDelayMs ?? 250;
  const max = opts.maxDelayMs ?? 8_000;
  const jitter = opts.jitterFn ?? Math.random;

  if (opts.retryAfterMs !== null && opts.retryAfterMs !== undefined && opts.retryAfterMs >= 0) {
    const jitterBoost = Math.round(jitter() * 150);
    return Math.min(Math.max(max, opts.retryAfterMs), opts.retryAfterMs + jitterBoost);
  }

  const exp = Math.min(max, base * Math.pow(2, Math.max(0, opts.attempt - 1)));
  // Equal jitter: half deterministic exponential + half random
  return Math.round(exp / 2 + jitter() * (exp / 2));
}

export function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
