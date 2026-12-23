export interface TmsErrorOptions {
  code: string;
  message: string;
  status?: number;
  retryable?: boolean;
  retryAfterMs?: number | null;
  endpoint?: string;
  awb?: string;
  cause?: unknown;
}

export class TmsApiError extends Error {
  readonly code: string;
  readonly status?: number;
  readonly retryable: boolean;
  readonly retryAfterMs: number | null;
  readonly endpoint?: string;
  readonly awb?: string;

  constructor(opts: TmsErrorOptions) {
    super(opts.message);
    this.name = "TmsApiError";
    this.code = opts.code;
    this.status = opts.status;
    this.retryable = opts.retryable ?? false;
    this.retryAfterMs = opts.retryAfterMs ?? null;
    this.endpoint = opts.endpoint;
    this.awb = opts.awb;
    if (opts.cause !== undefined) {
      (this as { cause?: unknown }).cause = opts.cause;
    }
  }

  toSafeLog() {
    return {
      name: this.name,
      code: this.code,
      status: this.status,
      retryable: this.retryable,
      endpoint: this.endpoint,
      awb: this.awb,
      message: this.message,
    };
  }
}

export class TmsTimeoutError extends TmsApiError {
  constructor(endpoint: string, timeoutMs: number, awb?: string) {
    super({
      code: "TIMEOUT",
      message: `TMS request timed out after ${timeoutMs}ms (${endpoint})`,
      retryable: true,
      endpoint,
      awb,
    });
    this.name = "TmsTimeoutError";
  }
}

export class TmsNetworkError extends TmsApiError {
  constructor(endpoint: string, cause: unknown, awb?: string) {
    super({
      code: "NETWORK_ERROR",
      message:
        cause instanceof Error
          ? `TMS network failure: ${cause.message}`
          : "TMS network failure",
      retryable: true,
      endpoint,
      awb,
      cause,
    });
    this.name = "TmsNetworkError";
  }
}

export class TmsValidationError extends TmsApiError {
  constructor(endpoint: string, message: string, awb?: string, cause?: unknown) {
    super({
      code: "INVALID_RESPONSE_SCHEMA",
      message: `Unexpected TMS response format for ${endpoint}: ${message}`,
      retryable: false,
      endpoint,
      awb,
      cause,
    });
    this.name = "TmsValidationError";
  }
}

export class TmsUncertainWriteError extends TmsApiError {
  readonly idempotencyKey: string;
  readonly attempts: number;

  constructor(opts: {
    endpoint: string;
    awb: string;
    idempotencyKey: string;
    attempts: number;
    cause?: unknown;
  }) {
    super({
      code: "UNCERTAIN_WRITE_OUTCOME",
      message: `Write to ${opts.endpoint} for ${opts.awb} could not be confirmed after ${opts.attempts} attempt(s) and read-back verification`,
      retryable: true,
      endpoint: opts.endpoint,
      awb: opts.awb,
      cause: opts.cause,
    });
    this.name = "TmsUncertainWriteError";
    this.idempotencyKey = opts.idempotencyKey;
    this.attempts = opts.attempts;
  }
}

export function isUncertainWriteFailure(err: unknown): boolean {
  if (err instanceof TmsTimeoutError || err instanceof TmsNetworkError) {
    return true;
  }
  if (err instanceof TmsApiError) {
    return (
      err.status === 500 ||
      err.status === 502 ||
      err.status === 503 ||
      err.status === 504
    );
  }
  return false;
}
