import crypto from "node:crypto";

export type RequestPriority = "high" | "normal";

export interface RateLimiterOptions {
  maxRequestsPerMinute?: number;
  windowMs?: number;
  nowFn?: () => number;
  sleepFn?: (ms: number) => Promise<void>;
}

interface KeyBucket {
  timestamps: number[];
  pausedUntil: number;
  queue: Promise<void>;
}

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export function hashApiKey(apiKey: string): string {
  return crypto.createHash("sha256").update(apiKey).digest("hex").slice(0, 16);
}

/**
 * Centralized per-API-key sliding-window rate limiter.
 * Serializes slot acquisition per key so concurrent requests cannot burst past
 * the TMS limit (30 requests/minute per key). Supports Retry-After pauses.
 */
export class TmsRateLimiter {
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly nowFn: () => number;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private readonly buckets = new Map<string, KeyBucket>();

  constructor(opts: RateLimiterOptions = {}) {
    // Cap strictly at 30 req/min; default to 28 for safe headroom
    const requested = opts.maxRequestsPerMinute ?? 28;
    this.maxRequests = Math.max(1, Math.min(30, requested));
    this.windowMs = opts.windowMs ?? 60_000;
    this.nowFn = opts.nowFn ?? (() => Date.now());
    this.sleepFn = opts.sleepFn ?? defaultSleep;
  }

  private getBucket(keyId: string): KeyBucket {
    let bucket = this.buckets.get(keyId);
    if (!bucket) {
      bucket = { timestamps: [], pausedUntil: 0, queue: Promise.resolve() };
      this.buckets.set(keyId, bucket);
    }
    return bucket;
  }

  /**
   * Pause further requests for a key (e.g., when TMS returns 429 + Retry-After).
   */
  pauseFor(keyId: string, delayMs: number): void {
    if (delayMs <= 0) return;
    const bucket = this.getBucket(keyId);
    const target = this.nowFn() + delayMs;
    if (target > bucket.pausedUntil) {
      bucket.pausedUntil = target;
    }
  }

  /**
   * Acquire a request slot for the given key hash.
   */
  async acquire(keyId: string, priority: RequestPriority = "normal"): Promise<void> {
    const bucket = this.getBucket(keyId);
    // Reserve slightly smaller headroom for background normal calls if near cap
    const effectiveLimit =
      priority === "high"
        ? this.maxRequests
        : Math.max(1, this.maxRequests - (this.maxRequests >= 4 ? 1 : 0));

    const run = bucket.queue.then(async () => {
      while (true) {
        const now = this.nowFn();

        if (bucket.pausedUntil > now) {
          await this.sleepFn(bucket.pausedUntil - now);
          continue;
        }

        const cutoff = now - this.windowMs;
        bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);

        if (bucket.timestamps.length < effectiveLimit) {
          bucket.timestamps.push(now);
          return;
        }

        const oldest = bucket.timestamps[0] ?? now;
        const waitMs = Math.max(10, oldest + this.windowMs - now);
        await this.sleepFn(waitMs);
      }
    });

    bucket.queue = run.catch(() => undefined);
    await run;
  }
}

/**
 * Shared singleton rate limiter across server requests in the same runtime.
 */
export const sharedTmsRateLimiter = new TmsRateLimiter({
  maxRequestsPerMinute: 28,
  windowMs: 60_000,
});
