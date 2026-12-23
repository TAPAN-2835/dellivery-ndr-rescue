import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildIdempotencyKey,
  DelliveryTmsClient,
  InMemoryWritebackStore,
  TmsApiError,
  TmsRateLimiter,
  TmsTimeoutError,
  TmsUncertainWriteError,
} from "../src/lib/tms";

function jsonResponse(body: unknown, status = 200, headers?: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

function makeNdr(index: number) {
  return {
    ndr_id: `NDRTEST${String(index).padStart(5, "0")}`,
    awb: `DLVTEST${String(index).padStart(5, "0")}`,
    brand: "Wakefit",
    reason_code: "CUSTOMER_NOT_REACHABLE" as const,
    courier_remark: "Phone switched off",
    attempt_no: 1,
    attempted_at: "2026-12-22T10:00:00.000Z",
    payment_mode: "COD" as const,
    cod_amount: 599,
    customer: {
      name: "Test User",
      phone: "9876543210",
      preferred_language: "en" as const,
    },
    address: {
      line1: "10, MG Road",
      city: "Bengaluru",
      pincode: "560038",
    },
    items: [{ sku: "SKU1", name: "Pillow", qty: 1 }],
  };
}

function makeShipment(overrides: Record<string, unknown> = {}) {
  return {
    awb: "DLVTEST00001",
    brand: "Wakefit",
    status: "NDR",
    payment_mode: "COD",
    cod_amount: 599,
    address: { line1: "10, MG Road", city: "Bengaluru", pincode: "560038" },
    next_attempt: null,
    opted_out: false,
    payment_link: null,
    timeline: [
      {
        at: "2026-12-22T10:00:00.000Z",
        event: "DELIVERY_FAILED",
        detail: "CUSTOMER_NOT_REACHABLE",
      },
    ],
    ...overrides,
  };
}

describe("DelliveryTmsClient", () => {
  it("paginates GET /v1/ndr until next_page is null", async () => {
    const requestedUrls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.includes("page=1")) {
        return jsonResponse({
          data: [makeNdr(1), makeNdr(2)],
          page: 1,
          per_page: 2,
          total: 3,
          next_page: 2,
        });
      }
      return jsonResponse({
        data: [makeNdr(3)],
        page: 2,
        per_page: 2,
        total: 3,
        next_page: null,
      });
    };

    const client = new DelliveryTmsClient({
      apiKey: "test-key-pagination",
      fetchFn: mockFetch,
      rateLimiter: new TmsRateLimiter({ maxRequestsPerMinute: 30 }),
    });

    const events = await client.listAllNdrs({ status: "open", perPage: 2 });
    assert.equal(events.length, 3);
    assert.equal(events[0]?.awb, "DLVTEST00001");
    assert.equal(events[2]?.awb, "DLVTEST00003");
    assert.equal(requestedUrls.length, 2);
  });

  it("enforces centralized per-key rate limiting and pauses on 429 Retry-After", async () => {
    let fakeNow = 1_000_000;
    const sleeps: number[] = [];

    const limiter = new TmsRateLimiter({
      maxRequestsPerMinute: 3,
      windowMs: 60_000,
      nowFn: () => fakeNow,
      sleepFn: async (ms) => {
        sleeps.push(ms);
        fakeNow += ms;
      },
    });

    await limiter.acquire("keyA", "high");
    await limiter.acquire("keyA", "high");
    await limiter.acquire("keyA", "high");
    // 4th request must wait until the window rolls past the oldest request
    await limiter.acquire("keyA", "high");
    assert.equal(sleeps.length, 1);
    assert.equal(sleeps[0], 60_000);

    // 429 Retry-After integration
    const clientSleeps: number[] = [];
    let callCount = 0;
    const mockFetch: typeof fetch = async () => {
      callCount += 1;
      if (callCount === 1) {
        return jsonResponse(
          { error: { code: "RATE_LIMITED", message: "Too many requests" } },
          429,
          { "Retry-After": "2" }
        );
      }
      return jsonResponse({ pincode: "560038", valid: true, serviceable: true });
    };

    const client = new DelliveryTmsClient({
      apiKey: "test-key-429",
      fetchFn: mockFetch,
      sleepFn: async (ms) => {
        clientSleeps.push(ms);
      },
      jitterFn: () => 0,
      rateLimiter: new TmsRateLimiter({
        maxRequestsPerMinute: 30,
        sleepFn: async (ms) => {
          clientSleeps.push(ms);
        },
      }),
    });

    const res = await client.checkPincode("560038");
    assert.equal(res.serviceable, true);
    assert.equal(callCount, 2);
    assert.ok(clientSleeps.some((ms) => ms >= 2000));
  });

  it("retries transient 500, 502, 503, 504 errors with exponential backoff and jitter", async () => {
    const statuses = [500, 502, 503, 504];
    let idx = 0;
    const backoffDelays: number[] = [];

    const mockFetch: typeof fetch = async () => {
      if (idx < statuses.length) {
        const s = statuses[idx]!;
        idx += 1;
        return jsonResponse({ error: { code: "SERVER_ERROR", message: "flaky" } }, s);
      }
      return jsonResponse(makeShipment());
    };

    const client = new DelliveryTmsClient({
      apiKey: "test-key-5xx",
      maxRetries: 4,
      baseDelayMs: 100,
      maxDelayMs: 2_000,
      fetchFn: mockFetch,
      jitterFn: () => 0.5,
      sleepFn: async (ms) => {
        backoffDelays.push(ms);
      },
      rateLimiter: new TmsRateLimiter({ maxRequestsPerMinute: 30 }),
    });

    const shipment = await client.getShipment("DLVTEST00001");
    assert.equal(shipment.awb, "DLVTEST00001");
    assert.equal(idx, 4);
    assert.equal(backoffDelays.length, 4);
    // Exponential growth: 100->75, 200->150, 400->300, 800->600 with jitter=0.5
    assert.ok(backoffDelays[1]! > backoffDelays[0]!);
    assert.ok(backoffDelays[2]! > backoffDelays[1]!);
    assert.ok(backoffDelays[3]! > backoffDelays[2]!);
  });

  it("recovers from a lost write response via read-back verification without duplicating writes", async () => {
    const store = new InMemoryWritebackStore();
    let postCalls = 0;
    let getCalls = 0;
    const idempotencyHeaders: string[] = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (init?.method === "POST" && url.endsWith("/reattempt")) {
        postCalls += 1;
        const hdrs = new Headers(init.headers);
        idempotencyHeaders.push(hdrs.get("Idempotency-Key") ?? "");
        // Simulate server committing write, then dropping response with 502
        return jsonResponse(
          { error: { code: "BAD_GATEWAY", message: "response lost" } },
          502
        );
      }
      if (url.includes("/v1/shipments/DLVTEST00001")) {
        getCalls += 1;
        return jsonResponse(
          makeShipment({
            status: "REATTEMPT_SCHEDULED",
            next_attempt: { date: "2026-12-23", slot: "morning" },
            timeline: [
              {
                at: "2026-12-22T10:00:00.000Z",
                event: "DELIVERY_FAILED",
                detail: "CUSTOMER_NOT_REACHABLE",
              },
              {
                at: "2026-12-22T10:05:00.000Z",
                event: "REATTEMPT_SCHEDULED",
                detail: "2026-12-23 morning: confirmed",
              },
            ],
          })
        );
      }
      return jsonResponse({}, 404);
    };

    const client = new DelliveryTmsClient({
      apiKey: "test-key-lost-response",
      fetchFn: mockFetch,
      writebackStore: store,
      sleepFn: async () => undefined,
      rateLimiter: new TmsRateLimiter({ maxRequestsPerMinute: 30 }),
    });

    const result = await client.scheduleReattempt("DLVTEST00001", {
      date: "2026-12-23",
      slot: "morning",
      note: "confirmed",
    });

    assert.equal(result.verifiedViaReadback, true);
    assert.equal(result.deduplicated, false);
    assert.equal(result.snapshot.status, "REATTEMPT_SCHEDULED");
    assert.equal(postCalls, 1, "Must NOT replay POST after read-back confirms commit");
    assert.equal(getCalls, 1);
    assert.ok(idempotencyHeaders[0]!.startsWith("dlv_reattempt_"));

    const persisted = store.listAll();
    assert.equal(persisted.length, 1);
    assert.equal(persisted[0]?.status, "verified");
    assert.equal(persisted[0]?.verifiedViaReadback, true);
  });

  it("prevents duplicate reschedules and repeated address updates with stable Idempotency-Key", async () => {
    const store = new InMemoryWritebackStore();
    let reattemptPosts = 0;
    let addressPosts = 0;
    const seenKeys = new Set<string>();

    // Canonical key equality regardless of field order
    const k1 = buildIdempotencyKey({
      awb: "DLVTEST00001",
      action: "reattempt",
      payload: { date: "2026-12-23", slot: "evening", note: "ok" },
      scope: "s1",
    });
    const k2 = buildIdempotencyKey({
      awb: "DLVTEST00001",
      action: "reattempt",
      payload: { note: "ok", slot: "evening", date: "2026-12-23" },
      scope: "s1",
    });
    assert.equal(k1, k2);

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes("/v1/pincodes/560038")) {
        return jsonResponse({ pincode: "560038", valid: true, serviceable: true });
      }
      if (init?.method === "POST" && url.endsWith("/reattempt")) {
        reattemptPosts += 1;
        seenKeys.add(new Headers(init.headers).get("Idempotency-Key") ?? "");
        return jsonResponse({
          awb: "DLVTEST00001",
          status: "REATTEMPT_SCHEDULED",
          next_attempt: { date: "2026-12-23", slot: "evening" },
          address: { line1: "10, MG Road", city: "Bengaluru", pincode: "560038" },
          payment_mode: "COD",
          payment_link: null,
          opted_out: false,
        });
      }
      if (init?.method === "POST" && url.endsWith("/address")) {
        addressPosts += 1;
        return jsonResponse({
          awb: "DLVTEST00001",
          status: "REATTEMPT_SCHEDULED",
          next_attempt: { date: "2026-12-23", slot: "evening" },
          address: {
            line1: "Flat 302",
            landmark: "SBI ATM",
            city: "Bengaluru",
            pincode: "560038",
          },
          payment_mode: "COD",
          payment_link: null,
          opted_out: false,
        });
      }
      return jsonResponse({}, 404);
    };

    const client = new DelliveryTmsClient({
      apiKey: "test-key-dedupe",
      fetchFn: mockFetch,
      writebackStore: store,
      rateLimiter: new TmsRateLimiter({ maxRequestsPerMinute: 30 }),
    });

    const r1 = await client.scheduleReattempt("DLVTEST00001", {
      date: "2026-12-23",
      slot: "evening",
      note: "ok",
    });
    const r2 = await client.scheduleReattempt("DLVTEST00001", {
      date: "2026-12-23",
      slot: "evening",
      note: "ok",
    });
    assert.equal(r1.deduplicated, false);
    assert.equal(r2.deduplicated, true);
    assert.equal(r1.idempotencyKey, r2.idempotencyKey);
    assert.equal(reattemptPosts, 1);

    const a1 = await client.updateAddress("DLVTEST00001", {
      line1: "Flat 302",
      landmark: "SBI ATM",
      city: "Bengaluru",
      pincode: "560038",
    });
    const a2 = await client.updateAddress("DLVTEST00001", {
      line1: "Flat 302",
      landmark: "SBI ATM",
      city: "Bengaluru",
      pincode: "560038",
    });
    assert.equal(a1.deduplicated, false);
    assert.equal(a2.deduplicated, true);
    assert.equal(addressPosts, 1);
  });

  it("does not retry invalid API keys (401 UNAUTHORIZED) or OPTED_OUT (409)", async () => {
    let authCalls = 0;
    const mock401: typeof fetch = async () => {
      authCalls += 1;
      return jsonResponse(
        { error: { code: "UNAUTHORIZED", message: "Missing or invalid API key" } },
        401
      );
    };

    const badClient = new DelliveryTmsClient({
      apiKey: "invalid-key",
      maxRetries: 3,
      fetchFn: mock401,
      rateLimiter: new TmsRateLimiter({ maxRequestsPerMinute: 30 }),
    });

    await assert.rejects(
      () => badClient.listNdrs(),
      (err: unknown) =>
        err instanceof TmsApiError &&
        err.status === 401 &&
        err.code === "UNAUTHORIZED" &&
        err.retryable === false
    );
    assert.equal(authCalls, 1);

    let optOutCalls = 0;
    const mock409: typeof fetch = async () => {
      optOutCalls += 1;
      return jsonResponse(
        { error: { code: "OPTED_OUT", message: "Customer opted out of messages" } },
        409
      );
    };
    const optClient = new DelliveryTmsClient({
      apiKey: "opt-key",
      maxRetries: 3,
      fetchFn: mock409,
      rateLimiter: new TmsRateLimiter({ maxRequestsPerMinute: 30 }),
    });
    await assert.rejects(
      () => optClient.confirmRto("DLVTEST00001", { reason: "refused" }),
      (err: unknown) =>
        err instanceof TmsApiError &&
        err.status === 409 &&
        err.code === "OPTED_OUT"
    );
    assert.equal(optOutCalls, 1);
  });

  it("handles TMS request timeouts cleanly for reads and unconfirmed writes", async () => {
    let readCalls = 0;
    const hangingFetch: typeof fetch = async (_input, init) => {
      readCalls += 1;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const err = new Error("aborted");
          err.name = "AbortError";
          reject(err);
        });
      });
    };

    const client = new DelliveryTmsClient({
      apiKey: "timeout-key",
      timeoutMs: 25,
      maxRetries: 1,
      baseDelayMs: 5,
      fetchFn: hangingFetch,
      sleepFn: async () => undefined,
      rateLimiter: new TmsRateLimiter({ maxRequestsPerMinute: 30 }),
    });

    await assert.rejects(
      () => client.getShipment("DLVTEST00001"),
      (err: unknown) => err instanceof TmsTimeoutError && err.code === "TIMEOUT"
    );
    assert.equal(readCalls, 2);

    // On a write where both POST and read-back time out, must throw TmsUncertainWriteError
    const store = new InMemoryWritebackStore();
    const writeKeys: string[] = [];
    const hangingWriteFetch: typeof fetch = async (_input, init) => {
      if (init?.method === "POST") {
        writeKeys.push(new Headers(init.headers).get("Idempotency-Key") ?? "");
      }
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const err = new Error("aborted");
          err.name = "AbortError";
          reject(err);
        });
      });
    };

    const writeClient = new DelliveryTmsClient({
      apiKey: "timeout-write-key",
      timeoutMs: 20,
      maxRetries: 1,
      baseDelayMs: 5,
      fetchFn: hangingWriteFetch,
      writebackStore: store,
      sleepFn: async () => undefined,
      rateLimiter: new TmsRateLimiter({ maxRequestsPerMinute: 30 }),
    });

    await assert.rejects(
      () =>
        writeClient.scheduleReattempt("DLVTEST00001", {
          date: "2026-12-23",
          slot: "afternoon",
          note: "timeout test",
        }),
      (err: unknown) => err instanceof TmsUncertainWriteError
    );
    assert.equal(writeKeys.length, 2);
    assert.equal(
      writeKeys[0],
      writeKeys[1],
      "Retries MUST reuse the exact same Idempotency-Key"
    );
    assert.equal(store.listAll()[0]?.status, "failed");
  });

  it("rejects invalid and unserviceable pincodes (HTTP 200) before calling /address", async () => {
    let addressCalled = false;
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/v1/pincodes/41102")) {
        return jsonResponse({ pincode: "41102", valid: false, serviceable: false });
      }
      if (url.endsWith("/v1/pincodes/999999")) {
        return jsonResponse({ pincode: "999999", valid: true, serviceable: false });
      }
      if (url.endsWith("/address")) {
        addressCalled = true;
      }
      return jsonResponse({}, 404);
    };

    const client = new DelliveryTmsClient({
      apiKey: "pin-key",
      fetchFn: mockFetch,
      rateLimiter: new TmsRateLimiter({ maxRequestsPerMinute: 30 }),
    });

    await assert.rejects(
      () =>
        client.updateAddress("DLVTEST00001", {
          line1: "Flat 101",
          landmark: "Park",
          city: "Pune",
          pincode: "41102",
        }),
      /invalid|6/i
    );

    await assert.rejects(
      () =>
        client.updateAddress("DLVTEST00001", {
          line1: "Flat 101",
          landmark: "Park",
          city: "Pune",
          pincode: "999999",
        }),
      (err: unknown) =>
        err instanceof TmsApiError && err.code === "NOT_SERVICEABLE"
    );
    assert.equal(addressCalled, false);
  });
});
