import type { z } from "zod";
import {
  tmsErrorSchema,
  tmsNdrListResponseSchema,
  tmsPincodeResponseSchema,
  tmsShipmentResponseSchema,
  tmsTenantResponseSchema,
  tmsWriteSnapshotResponseSchema,
  tmsReattemptPayloadSchema,
  tmsAddressPayloadSchema,
  tmsPaymentModePayloadSchema,
  tmsRtoPayloadSchema,
  type TmsNdrListResponse,
  type TmsPincodeResponse,
  type TmsShipmentResponse,
  type TmsWriteSnapshot,
} from "@/lib/schemas/tms";
import { ndrEventSchema, type NdrEvent, type NdrReasonCode } from "@/lib/schemas/ndr";
import {
  isUncertainWriteFailure,
  TmsApiError,
  TmsNetworkError,
  TmsTimeoutError,
  TmsUncertainWriteError,
  TmsValidationError,
} from "./errors";
import {
  hashApiKey,
  sharedTmsRateLimiter,
  type RequestPriority,
  type TmsRateLimiter,
} from "./rate-limiter";
import {
  computeBackoffMs,
  defaultSleep,
  isRetryableStatus,
  parseRetryAfterMs,
} from "./retry";
import {
  buildIdempotencyKey,
  verifyMutationInShipment,
  type TmsWriteAction,
} from "./idempotency";
import type { WritebackStore } from "./writeback-store";

export const DEFAULT_TMS_BASE_URL = "https://d2fx6o52qv8n2b.cloudfront.net";

export interface TmsLogger {
  info?: (msg: string, meta?: Record<string, unknown>) => void;
  warn?: (msg: string, meta?: Record<string, unknown>) => void;
  error?: (msg: string, meta?: Record<string, unknown>) => void;
}

export interface TmsClientConfig {
  apiKey: string;
  baseUrl?: string;
  timeoutMs?: number;
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  rateLimiter?: TmsRateLimiter;
  writebackStore?: WritebackStore;
  fetchFn?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
  jitterFn?: () => number;
  logger?: TmsLogger;
}

export interface WriteExecutionOptions {
  conversationId?: string | null;
  idempotencyScope?: string;
  priority?: RequestPriority;
}

export interface WriteResult {
  snapshot: TmsWriteSnapshot;
  idempotencyKey: string;
  attempts: number;
  verifiedViaReadback: boolean;
  deduplicated: boolean;
}

function snapshotFromShipment(s: TmsShipmentResponse): TmsWriteSnapshot {
  return {
    awb: s.awb,
    status: s.status,
    next_attempt: s.next_attempt,
    address: s.address,
    payment_mode: s.payment_mode,
    payment_link: s.payment_link ?? null,
    opted_out: s.opted_out,
  };
}

/**
 * Create a fresh sandbox tenant key (unauthenticated endpoint).
 */
export async function createSandboxTenant(
  name: string,
  opts?: { baseUrl?: string; fetchFn?: typeof fetch; timeoutMs?: number }
) {
  const baseUrl = (opts?.baseUrl ?? DEFAULT_TMS_BASE_URL).replace(/\/+$/, "");
  const fetchFn = opts?.fetchFn ?? fetch;
  const controller = new AbortController();
  const timeoutMs = opts?.timeoutMs ?? 10_000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchFn(`${baseUrl}/v1/sandbox/tenants`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ name }),
      signal: controller.signal,
    });
    const text = await res.text();
    const json = text ? JSON.parse(text) : {};
    if (!res.ok) {
      const parsedErr = tmsErrorSchema.safeParse(json);
      throw new TmsApiError({
        code: parsedErr.success ? parsedErr.data.error.code : `HTTP_${res.status}`,
        message: parsedErr.success
          ? parsedErr.data.error.message
          : `Failed to create sandbox tenant (${res.status})`,
        status: res.status,
        retryable: isRetryableStatus(res.status),
        endpoint: "/v1/sandbox/tenants",
      });
    }
    const parsed = tmsTenantResponseSchema.safeParse(json);
    if (!parsed.success) {
      throw new TmsValidationError(
        "/v1/sandbox/tenants",
        parsed.error.message,
        undefined,
        parsed.error
      );
    }
    return parsed.data;
  } finally {
    clearTimeout(timer);
  }
}

export class DelliveryTmsClient {
  private readonly apiKey: string;
  private readonly keyId: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly baseDelayMs: number;
  private readonly maxDelayMs: number;
  private readonly rateLimiter: TmsRateLimiter;
  private readonly writebackStore?: WritebackStore;
  private readonly fetchFn: typeof fetch;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private readonly jitterFn: () => number;
  private readonly logger?: TmsLogger;

  constructor(config: TmsClientConfig) {
    if (!config.apiKey || !config.apiKey.trim()) {
      throw new TmsApiError({
        code: "MISSING_API_KEY",
        message: "TMS API key is required",
        retryable: false,
      });
    }
    this.apiKey = config.apiKey.trim();
    this.keyId = hashApiKey(this.apiKey);
    this.baseUrl = (config.baseUrl ?? DEFAULT_TMS_BASE_URL).replace(/\/+$/, "");
    this.timeoutMs = config.timeoutMs ?? 10_000;
    this.maxRetries = Math.max(0, config.maxRetries ?? 3);
    this.baseDelayMs = config.baseDelayMs ?? 250;
    this.maxDelayMs = config.maxDelayMs ?? 6_000;
    this.rateLimiter = config.rateLimiter ?? sharedTmsRateLimiter;
    this.writebackStore = config.writebackStore;
    this.fetchFn = config.fetchFn ?? fetch;
    this.sleepFn = config.sleepFn ?? defaultSleep;
    this.jitterFn = config.jitterFn ?? Math.random;
    this.logger = config.logger;
  }

  private async requestOnce(params: {
    method: "GET" | "POST";
    path: string;
    body?: Record<string, unknown>;
    idempotencyKey?: string;
    priority: RequestPriority;
    awb?: string;
  }): Promise<{ status: number; json: unknown; headers: Headers }> {
    await this.rateLimiter.acquire(this.keyId, params.priority);

    const url = `${this.baseUrl}${params.path}`;
    const headers: Record<string, string> = {
      Accept: "application/json",
      Authorization: `Bearer ${this.apiKey}`,
    };
    if (params.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    if (params.idempotencyKey) {
      headers["Idempotency-Key"] = params.idempotencyKey;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    let response: Response;
    try {
      response = await this.fetchFn(url, {
        method: params.method,
        headers,
        body: params.body !== undefined ? JSON.stringify(params.body) : undefined,
        signal: controller.signal,
      });
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        throw new TmsTimeoutError(params.path, this.timeoutMs, params.awb);
      }
      throw new TmsNetworkError(params.path, err, params.awb);
    } finally {
      clearTimeout(timer);
    }

    const rawText = await response.text();
    let json: unknown = {};
    if (rawText.trim().length > 0) {
      try {
        json = JSON.parse(rawText);
      } catch {
        // Non-JSON body (e.g. proxy 502 HTML page)
        json = { raw: rawText.slice(0, 200) };
      }
    }

    if (!response.ok) {
      const retryAfterMs = parseRetryAfterMs(
        response.headers.get("retry-after")
      );
      if (response.status === 429 && retryAfterMs !== null) {
        this.rateLimiter.pauseFor(this.keyId, retryAfterMs);
      }

      const parsedErr = tmsErrorSchema.safeParse(json);
      const code = parsedErr.success
        ? parsedErr.data.error.code
        : `HTTP_${response.status}`;
      const message = parsedErr.success
        ? parsedErr.data.error.message
        : `TMS HTTP ${response.status} on ${params.path}`;

      throw new TmsApiError({
        code,
        message,
        status: response.status,
        retryable: isRetryableStatus(response.status),
        retryAfterMs,
        endpoint: params.path,
        awb: params.awb,
      });
    }

    return { status: response.status, json, headers: response.headers };
  }

  private async requestWithRetry<T>(params: {
    method: "GET" | "POST";
    path: string;
    schema: z.ZodType<T>;
    body?: Record<string, unknown>;
    idempotencyKey?: string;
    priority: RequestPriority;
    awb?: string;
  }): Promise<T> {
    const maxAttempts = this.maxRetries + 1;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const res = await this.requestOnce(params);
        const parsed = params.schema.safeParse(res.json);
        if (!parsed.success) {
          throw new TmsValidationError(
            params.path,
            parsed.error.issues
              .map((i) => `${i.path.join(".")}: ${i.message}`)
              .join("; "),
            params.awb,
            parsed.error
          );
        }
        return parsed.data;
      } catch (err) {
        const retryable = err instanceof TmsApiError && err.retryable;
        if (!retryable || attempt >= maxAttempts) {
          throw err;
        }

        const delayMs = computeBackoffMs({
          attempt,
          baseDelayMs: this.baseDelayMs,
          maxDelayMs: this.maxDelayMs,
          retryAfterMs: err.retryAfterMs,
          jitterFn: this.jitterFn,
        });

        this.logger?.warn?.("tms_request_retry", {
          endpoint: params.path,
          awb: params.awb,
          attempt,
          delayMs,
          code: err.code,
          status: err.status,
        });

        await this.sleepFn(delayMs);
      }
    }

    throw new TmsNetworkError(params.path, new Error("Retries exhausted"), params.awb);
  }

  /**
   * Fetch a single page of NDR events.
   */
  async listNdrs(params: {
    status?: "open" | "closed";
    page?: number;
    perPage?: number;
    priority?: RequestPriority;
  } = {}): Promise<TmsNdrListResponse> {
    const qs = new URLSearchParams();
    qs.set("status", params.status ?? "open");
    qs.set("page", String(Math.max(1, params.page ?? 1)));
    qs.set("per_page", String(Math.min(50, Math.max(1, params.perPage ?? 50))));

    return this.requestWithRetry({
      method: "GET",
      path: `/v1/ndr?${qs.toString()}`,
      schema: tmsNdrListResponseSchema,
      priority: params.priority ?? "normal",
    });
  }

  /**
   * Traverse paginated NDR feed until next_page is null (or maxPages reached).
   */
  async listAllNdrs(params: {
    status?: "open" | "closed";
    perPage?: number;
    maxPages?: number;
    onPage?: (pageRes: TmsNdrListResponse) => Promise<void> | void;
  } = {}): Promise<NdrEvent[]> {
    const events: NdrEvent[] = [];
    const maxPages = params.maxPages ?? 100;
    let page: number | null = 1;
    let pagesFetched = 0;

    while (page !== null && pagesFetched < maxPages) {
      const res = await this.listNdrs({
        status: params.status ?? "open",
        page,
        perPage: params.perPage ?? 50,
        priority: "normal",
      });
      events.push(...res.data);
      pagesFetched += 1;
      if (params.onPage) {
        await params.onPage(res);
      }
      page = res.next_page;
    }

    return events;
  }

  /**
   * Fetch NDR event info by exact AWB. Returns null if not found.
   */
  async getNdrByAwb(awb: string): Promise<NdrEvent | null> {
    const trimmed = awb.trim();
    const res = await this.requestWithRetry({
      method: "GET",
      path: `/v1/ndr?awb=${encodeURIComponent(trimmed)}`,
      schema: tmsNdrListResponseSchema,
      priority: "high",
      awb: trimmed,
    });
    return res.data[0] ?? null;
  }

  /**
   * Fetch shipment status, address, payment mode, opt-out flag, and timeline.
   */
  async getShipment(
    awb: string,
    priority: RequestPriority = "high"
  ): Promise<TmsShipmentResponse> {
    const trimmed = awb.trim();
    return this.requestWithRetry({
      method: "GET",
      path: `/v1/shipments/${encodeURIComponent(trimmed)}`,
      schema: tmsShipmentResponseSchema,
      priority,
      awb: trimmed,
    });
  }

  /**
   * Check pincode validity & serviceability.
   * Note: TMS returns HTTP 200 even when valid=false or serviceable=false.
   */
  async checkPincode(pincode: string): Promise<TmsPincodeResponse> {
    const trimmed = pincode.trim();
    return this.requestWithRetry({
      method: "GET",
      path: `/v1/pincodes/${encodeURIComponent(trimmed)}`,
      schema: tmsPincodeResponseSchema,
      priority: "high",
    });
  }

  /**
   * Register webhook receiver for ndr.created events.
   */
  async registerWebhook(url: string): Promise<void> {
    await this.requestOnce({
      method: "POST",
      path: "/v1/webhooks",
      body: { url },
      priority: "normal",
    });
  }

  /**
   * Create a fresh synthetic NDR in the sandbox (for integration tests/demos).
   */
  async createSandboxNdr(payload: {
    reason_code: NdrReasonCode;
    language: "en" | "hi" | "ta";
    customer_name: string;
  }): Promise<NdrEvent> {
    return this.requestWithRetry({
      method: "POST",
      path: "/v1/sandbox/ndr",
      body: payload,
      schema: ndrEventSchema,
      priority: "high",
    });
  }

  /**
   * Execute an idempotent shipment write with:
   * - Deterministic Idempotency-Key (never regenerated on retry)
   * - Deduplication against previously verified writeback records
   * - Read-back verification after lost responses / timeouts / 5xx
   * - Persistent attempt ledger via WritebackStore
   */
  private async executeIdempotentWrite(params: {
    awb: string;
    action: TmsWriteAction;
    endpoint: string;
    payload: Record<string, unknown>;
    opts?: WriteExecutionOptions;
  }): Promise<WriteResult> {
    const awb = params.awb.trim();
    const idempotencyKey = buildIdempotencyKey({
      awb,
      action: params.action,
      payload: params.payload,
      scope: params.opts?.idempotencyScope ?? this.keyId,
    });

    // 1. Short-circuit if this exact logical write was already verified
    const existing = await this.writebackStore?.getByIdempotencyKey(
      idempotencyKey
    );
    if (existing?.status === "verified" && existing.responseSnapshot) {
      this.logger?.info?.("tms_write_deduplicated", {
        awb,
        action: params.action,
        endpoint: params.endpoint,
        idempotencyKey,
      });
      return {
        snapshot: existing.responseSnapshot,
        idempotencyKey,
        attempts: existing.attempts,
        verifiedViaReadback: existing.verifiedViaReadback,
        deduplicated: true,
      };
    }

    let attempts = existing?.attempts ?? 0;
    let lastHttpStatus: number | null = existing?.lastHttpStatus ?? null;
    let lastError: string | null = existing?.lastError ?? null;

    await this.writebackStore?.saveAttempt({
      idempotencyKey,
      awb,
      action: params.action,
      endpoint: params.endpoint,
      requestPayload: params.payload,
      status: "pending",
      attempts,
      lastHttpStatus,
      lastError,
      verifiedViaReadback: false,
      responseSnapshot: null,
      conversationId: params.opts?.conversationId ?? null,
    });

    const maxAttempts = this.maxRetries + 1;
    let finalCause: unknown;

    for (let attemptIdx = 1; attemptIdx <= maxAttempts; attemptIdx++) {
      attempts += 1;
      try {
        const res = await this.requestOnce({
          method: "POST",
          path: params.endpoint,
          body: params.payload,
          idempotencyKey,
          priority: params.opts?.priority ?? "high",
          awb,
        });

        const parsed = tmsWriteSnapshotResponseSchema.safeParse(res.json);
        if (!parsed.success) {
          throw new TmsValidationError(
            params.endpoint,
            parsed.error.message,
            awb,
            parsed.error
          );
        }

        await this.writebackStore?.saveAttempt({
          idempotencyKey,
          awb,
          action: params.action,
          endpoint: params.endpoint,
          requestPayload: params.payload,
          status: "verified",
          attempts,
          lastHttpStatus: res.status,
          lastError: null,
          verifiedViaReadback: false,
          responseSnapshot: parsed.data,
          conversationId: params.opts?.conversationId ?? null,
        });

        return {
          snapshot: parsed.data,
          idempotencyKey,
          attempts,
          verifiedViaReadback: false,
          deduplicated: false,
        };
      } catch (err) {
        finalCause = err;
        lastHttpStatus = err instanceof TmsApiError ? (err.status ?? null) : null;
        lastError = err instanceof Error ? err.message : String(err);

        // Non-retryable client error (401, 404, 409 OPTED_OUT, 422 BAD_DATE/PINCODE)
        if (err instanceof TmsApiError && !err.retryable) {
          await this.writebackStore?.saveAttempt({
            idempotencyKey,
            awb,
            action: params.action,
            endpoint: params.endpoint,
            requestPayload: params.payload,
            status: "failed",
            attempts,
            lastHttpStatus,
            lastError,
            verifiedViaReadback: false,
            responseSnapshot: null,
            conversationId: params.opts?.conversationId ?? null,
          });
          throw err;
        }

        // Critical: if response was lost (timeout/network/5xx), verify actual TMS state
        // BEFORE retrying so we don't repeat writes or falsely report failure.
        if (isUncertainWriteFailure(err)) {
          await this.writebackStore?.saveAttempt({
            idempotencyKey,
            awb,
            action: params.action,
            endpoint: params.endpoint,
            requestPayload: params.payload,
            status: "sent",
            attempts,
            lastHttpStatus,
            lastError,
            verifiedViaReadback: false,
            responseSnapshot: null,
            conversationId: params.opts?.conversationId ?? null,
          });

          const verified = await this.tryVerifyWriteByReadback(
            awb,
            params.action,
            params.payload
          );
          if (verified) {
            await this.writebackStore?.saveAttempt({
              idempotencyKey,
              awb,
              action: params.action,
              endpoint: params.endpoint,
              requestPayload: params.payload,
              status: "verified",
              attempts,
              lastHttpStatus,
              lastError: null,
              verifiedViaReadback: true,
              responseSnapshot: verified,
              conversationId: params.opts?.conversationId ?? null,
            });
            return {
              snapshot: verified,
              idempotencyKey,
              attempts,
              verifiedViaReadback: true,
              deduplicated: false,
            };
          }
        }

        if (attemptIdx < maxAttempts) {
          const delayMs = computeBackoffMs({
            attempt: attemptIdx,
            baseDelayMs: this.baseDelayMs,
            maxDelayMs: this.maxDelayMs,
            retryAfterMs: err instanceof TmsApiError ? err.retryAfterMs : null,
            jitterFn: this.jitterFn,
          });
          this.logger?.warn?.("tms_write_retry", {
            awb,
            action: params.action,
            attempt: attemptIdx,
            delayMs,
            idempotencyKey,
            status: lastHttpStatus,
          });
          await this.sleepFn(delayMs);
        }
      }
    }

    // Final verification attempt before throwing UncertainWriteError
    const finalReadback = await this.tryVerifyWriteByReadback(
      awb,
      params.action,
      params.payload
    );
    if (finalReadback) {
      await this.writebackStore?.saveAttempt({
        idempotencyKey,
        awb,
        action: params.action,
        endpoint: params.endpoint,
        requestPayload: params.payload,
        status: "verified",
        attempts,
        lastHttpStatus,
        lastError: null,
        verifiedViaReadback: true,
        responseSnapshot: finalReadback,
        conversationId: params.opts?.conversationId ?? null,
      });
      return {
        snapshot: finalReadback,
        idempotencyKey,
        attempts,
        verifiedViaReadback: true,
        deduplicated: false,
      };
    }

    await this.writebackStore?.saveAttempt({
      idempotencyKey,
      awb,
      action: params.action,
      endpoint: params.endpoint,
      requestPayload: params.payload,
      status: "failed",
      attempts,
      lastHttpStatus,
      lastError,
      verifiedViaReadback: false,
      responseSnapshot: null,
      conversationId: params.opts?.conversationId ?? null,
    });

    throw new TmsUncertainWriteError({
      endpoint: params.endpoint,
      awb,
      idempotencyKey,
      attempts,
      cause: finalCause,
    });
  }

  private async tryVerifyWriteByReadback(
    awb: string,
    action: TmsWriteAction,
    payload: Record<string, unknown>
  ): Promise<TmsWriteSnapshot | null> {
    try {
      const shipment = await this.getShipment(awb, "high");
      if (verifyMutationInShipment(shipment, action, payload)) {
        return snapshotFromShipment(shipment);
      }
      return null;
    } catch {
      return null;
    }
  }

  async scheduleReattempt(
    awb: string,
    payload: { date: string; slot: "morning" | "afternoon" | "evening"; note: string },
    opts?: WriteExecutionOptions
  ): Promise<WriteResult> {
    const valid = tmsReattemptPayloadSchema.parse(payload);
    return this.executeIdempotentWrite({
      awb,
      action: "reattempt",
      endpoint: `/v1/shipments/${encodeURIComponent(awb.trim())}/reattempt`,
      payload: valid,
      opts,
    });
  }

  async updateAddress(
    awb: string,
    payload: { line1: string; landmark: string; city: string; pincode: string },
    opts?: WriteExecutionOptions & { skipPincodeCheck?: boolean }
  ): Promise<WriteResult> {
    const valid = tmsAddressPayloadSchema.parse(payload);

    if (!opts?.skipPincodeCheck) {
      const pinCheck = await this.checkPincode(valid.pincode);
      if (!pinCheck.valid) {
        throw new TmsApiError({
          code: "BAD_PINCODE",
          message: `Pincode ${valid.pincode} is invalid`,
          status: 422,
          retryable: false,
          endpoint: `/v1/pincodes/${valid.pincode}`,
          awb,
        });
      }
      if (!pinCheck.serviceable) {
        throw new TmsApiError({
          code: "NOT_SERVICEABLE",
          message: `Pincode ${valid.pincode} is not serviceable`,
          status: 422,
          retryable: false,
          endpoint: `/v1/pincodes/${valid.pincode}`,
          awb,
        });
      }
    }

    return this.executeIdempotentWrite({
      awb,
      action: "address_update",
      endpoint: `/v1/shipments/${encodeURIComponent(awb.trim())}/address`,
      payload: valid,
      opts,
    });
  }

  async convertToPrepaid(
    awb: string,
    opts?: WriteExecutionOptions
  ): Promise<WriteResult> {
    const valid = tmsPaymentModePayloadSchema.parse({ mode: "prepaid" });
    return this.executeIdempotentWrite({
      awb,
      action: "prepaid",
      endpoint: `/v1/shipments/${encodeURIComponent(awb.trim())}/payment-mode`,
      payload: valid,
      opts,
    });
  }

  async confirmRto(
    awb: string,
    payload: { reason: string },
    opts?: WriteExecutionOptions
  ): Promise<WriteResult> {
    const valid = tmsRtoPayloadSchema.parse(payload);
    return this.executeIdempotentWrite({
      awb,
      action: "rto",
      endpoint: `/v1/shipments/${encodeURIComponent(awb.trim())}/rto`,
      payload: valid,
      opts,
    });
  }

  async optOutCustomer(
    awb: string,
    opts?: WriteExecutionOptions
  ): Promise<WriteResult> {
    return this.executeIdempotentWrite({
      awb,
      action: "opt_out",
      endpoint: `/v1/shipments/${encodeURIComponent(awb.trim())}/opt-out`,
      payload: {},
      opts,
    });
  }
}
