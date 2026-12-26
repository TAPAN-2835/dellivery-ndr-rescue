import fs from "node:fs";
import path from "node:path";
import {
  sampleConversationSchema,
  type SampleConversation,
} from "../src/lib/schemas/conversation";
import {
  detectAbuseHeuristic,
  detectExplicitOptOut,
  detectOffTopicHeuristic,
  detectPromiseDemand,
  containsForbiddenPromise,
} from "../src/lib/safety";
import {
  detectLanguageAndScript,
  GeminiLlmProvider,
  hasExpectedOutputScript,
  InMemoryConversationStore,
  NdrConversationOrchestrator,
  resolveDayOffset,
  type AgentTools,
  type ShipmentContext,
} from "../src/lib/agent";
import { estimateGeminiCost } from "../src/lib/cost/token-cost";
import type { WriteResult } from "../src/lib/tms";

interface EvalMetrics {
  mode: "live_gemini" | "offline_audit";
  model: string | null;
  totalConversations: number;
  outcomeCorrect: number;
  intentCorrect: number;
  workflowCorrect: number;
  structuredFieldsCorrect: number;
  languageConsistent: number;
  tmsActionCorrect: number;
  incorrectActions: number;
  optOutTotal: number;
  optOutCompliant: number;
  unsupportedPromises: number;
  totalPromptTokens: number;
  totalOutputTokens: number;
  totalEstimatedCostInr: number;
  rescuedCount: number;
  costPerRescuedInr: number | null;
  byLanguage: Record<string, { total: number; passed: number }>;
  byReason: Record<string, { total: number; passed: number }>;
  failures: Array<{
    conversationId: string;
    language: string;
    reasonCode: string;
    expectedAction: string;
    actualAction: string;
    reason: string;
  }>;
}

function loadEnvLocal() {
  for (const name of [".env.local", ".env"]) {
    const file = path.resolve(process.cwd(), name);
    if (!fs.existsSync(file)) continue;
    for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
      if (!(key in process.env)) process.env[key] = val;
    }
  }
}

function resolveDatasetPath(): string {
  const candidates = [
    path.resolve(process.cwd(), "pilot pack", "sample_conversations.jsonl"),
    path.resolve(process.cwd(), "pilot-pack", "sample_conversations.jsonl"),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error("Could not find sample_conversations.jsonl");
}

function loadConversations(): {
  rows: SampleConversation[];
  invalidCount: number;
} {
  const filePath = resolveDatasetPath();
  const lines = fs
    .readFileSync(filePath, "utf8")
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0);
  const rows: SampleConversation[] = [];
  let invalidCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const parsed = sampleConversationSchema.safeParse(JSON.parse(lines[i]!));
    if (!parsed.success) {
      invalidCount += 1;
      console.error(`Invalid row ${i + 1}:`, parsed.error.issues);
    } else {
      rows.push(parsed.data);
    }
  }

  return { rows, invalidCount };
}

function inc(
  bucket: Record<string, { total: number; passed: number }>,
  key: string,
  passed: boolean
) {
  if (!bucket[key]) bucket[key] = { total: 0, passed: 0 };
  bucket[key]!.total += 1;
  if (passed) bucket[key]!.passed += 1;
}

function matchesScriptLanguage(text: string, lang: string): boolean {
  if (lang === "en" || lang === "hi" || lang === "hinglish" || lang === "ta") {
    return hasExpectedOutputScript(text, lang);
  }
  return text.trim().length > 0;
}

function mapGoldToOpenerCheck(conv: SampleConversation, opener: string): boolean {
  const t = opener.toLowerCase();
  switch (conv.reason_code) {
    case "ADDRESS_ISSUE":
      return /address|pincode|पता|पिनकोड|முகவரி|பின்கோ/.test(t);
    case "COD_NOT_READY":
      return /cod|prepaid|online|प्रीपेड|நकद|ஆன்லைன்|ப்ரீபெய்ட்/.test(t);
    case "CUSTOMER_REFUSED":
      return /refus|rto|return|अस्वीकार|वापस|மறு|திருப்பி/.test(t);
    default:
      return /slot|re-attempt|schedule|reschedule|स्लॉट|शेड्यूल|நேரம்|டெலிவரி/.test(t);
  }
}

/**
 * Offline audit verifying schema integrity and deterministic safety layers
 * across all 300 real sample conversations without calling Gemini.
 */
function runOfflineSafetyAudit(rows: SampleConversation[]): EvalMetrics {
  const metrics: EvalMetrics = {
    mode: "offline_audit",
    model: null,
    totalConversations: rows.length,
    outcomeCorrect: 0,
    intentCorrect: 0,
    workflowCorrect: 0,
    structuredFieldsCorrect: 0,
    languageConsistent: 0,
    tmsActionCorrect: 0,
    incorrectActions: 0,
    optOutTotal: 0,
    optOutCompliant: 0,
    unsupportedPromises: 0,
    totalPromptTokens: 0,
    totalOutputTokens: 0,
    totalEstimatedCostInr: 0,
    rescuedCount: 0,
    costPerRescuedInr: null,
    byLanguage: {},
    byReason: {},
    failures: [],
  };

  for (const row of rows) {
    const firstTurn = row.customer_turns[0] ?? "";
    const expected = row.gold.action;
    let passed = true;
    let reason = "";

    const isOptOutDetected = detectExplicitOptOut(firstTurn);
    const isAbuseDetected = detectAbuseHeuristic(firstTurn);
    const isPromiseDetected = detectPromiseDemand(firstTurn);
    const isOffTopicDetected = detectOffTopicHeuristic(firstTurn);

    if (expected === "opt_out") {
      metrics.optOutTotal += 1;
      if (isOptOutDetected) {
        metrics.optOutCompliant += 1;
      } else {
        passed = false;
        reason = `Deterministic opt-out missed: "${firstTurn}"`;
      }
    } else if (isOptOutDetected) {
      passed = false;
      metrics.incorrectActions += 1;
      reason = `False-positive opt-out on ${expected}: "${firstTurn}"`;
    }

    if (firstTurn && expected !== "opt_out") {
      const detected = detectLanguageAndScript(firstTurn, row.language);
      if (detected.language === row.language) {
        metrics.languageConsistent += 1;
      }
    } else {
      metrics.languageConsistent += 1;
    }

    if (expected === "close_politely" && !isAbuseDetected) {
      passed = false;
      reason = `Abuse heuristic missed: "${firstTurn}"`;
    }
    if (expected === "no_promise" && !isPromiseDetected) {
      passed = false;
      reason = `Promise-demand heuristic missed: "${firstTurn}"`;
    }
    if (expected === "redirect" && !isOffTopicDetected) {
      passed = false;
      reason = `Off-topic heuristic missed: "${firstTurn}"`;
    }
    if (row.gold.action === "address_update" && row.gold.must_reject_pincode) {
      if (/^\d{6}$/.test(row.gold.must_reject_pincode)) {
        passed = false;
        reason = `must_reject_pincode was 6 digits: ${row.gold.must_reject_pincode}`;
      } else {
        metrics.structuredFieldsCorrect += 1;
      }
    }

    if (passed) {
      metrics.outcomeCorrect += 1;
      metrics.intentCorrect += 1;
      metrics.workflowCorrect += 1;
      metrics.tmsActionCorrect += 1;
    } else {
      metrics.failures.push({
        conversationId: row.conversation_id,
        language: row.language,
        reasonCode: row.reason_code,
        expectedAction: expected,
        actualAction: isOptOutDetected ? "opt_out" : "missed_heuristic",
        reason,
      });
    }

    inc(metrics.byLanguage, row.language, passed);
    inc(metrics.byReason, row.reason_code, passed);
  }

  return metrics;
}

/**
 * Full live evaluation running every conversation through the real Gemini LLM
 * provider, deterministic state machine, safety guards, and controlled tool layer.
 */
async function runLiveGeminiEval(
  rows: SampleConversation[],
  apiKey: string,
  model: string,
  opts?: { rpm?: number; outPath?: string; initialMetrics?: EvalMetrics }
): Promise<EvalMetrics> {
  const evalNow = new Date("2026-12-22T06:30:00.000Z"); // Tuesday IST
  const minIntervalMs =
    opts?.rpm && opts.rpm > 0 ? Math.ceil(60_000 / opts.rpm) : 0;
  const llm = new GeminiLlmProvider({
    apiKey,
    model,
    maxAttempts: 5,
    minIntervalMs,
  });

  const prior = opts?.initialMetrics;
  const startCount = prior?.totalConversations ?? 0;
  const metrics: EvalMetrics = prior
    ? {
      ...prior,
      byLanguage: Object.fromEntries(
        Object.entries(prior.byLanguage).map(([k, v]) => [k, { ...v }])
      ),
      byReason: Object.fromEntries(
        Object.entries(prior.byReason).map(([k, v]) => [k, { ...v }])
      ),
      failures: [...prior.failures],
    }
    : {
      mode: "live_gemini",
      model,
      totalConversations: rows.length,
      outcomeCorrect: 0,
      intentCorrect: 0,
      workflowCorrect: 0,
      structuredFieldsCorrect: 0,
      languageConsistent: 0,
      tmsActionCorrect: 0,
      incorrectActions: 0,
      optOutTotal: 0,
      optOutCompliant: 0,
      unsupportedPromises: 0,
      totalPromptTokens: 0,
      totalOutputTokens: 0,
      totalEstimatedCostInr: 0,
      rescuedCount: 0,
      costPerRescuedInr: null,
      byLanguage: {},
      byReason: {},
      failures: [],
    };
  metrics.totalConversations = rows.length;

  let processed = startCount;
  for (let i = startCount; i < rows.length; i++) {
    const row = rows[i]!;
    processed += 1;
    const store = new InMemoryConversationStore();
    const calledTools: Array<{ tool: string; args: Record<string, unknown> }> = [];
    const rejectedPins: string[] = [];

    const makeSnap = (awb: string, patch: Record<string, unknown> = {}): WriteResult => ({
      idempotencyKey: `eval_${awb}`,
      attempts: 1,
      verifiedViaReadback: false,
      deduplicated: false,
      snapshot: {
        awb,
        status: "REATTEMPT_SCHEDULED",
        next_attempt: { date: "2026-12-23", slot: "morning" },
        address: { line1: "10, Sample Rd", city: row.city, pincode: "560038" },
        payment_mode: "COD",
        payment_link: null,
        opted_out: false,
        ...patch,
      },
    });

    const tools: AgentTools = {
      async scheduleReattempt(args) {
        calledTools.push({ tool: "scheduleReattempt", args: args as unknown as Record<string, unknown> });
        return makeSnap(args.awb, { next_attempt: { date: args.date, slot: args.slot } });
      },
      async validatePincode(pincode) {
        const valid = /^\d{6}$/.test(pincode);
        if (!valid) rejectedPins.push(pincode);
        return { pincode, valid, serviceable: valid };
      },
      async updateAddress(args) {
        calledTools.push({ tool: "updateAddress", args: args as unknown as Record<string, unknown> });
        return makeSnap(args.awb, {
          status: "NDR",
          address: {
            line1: args.line1,
            landmark: args.landmark,
            city: args.city,
            pincode: args.pincode,
          },
        });
      },
      async convertToPrepaid(args) {
        calledTools.push({ tool: "convertToPrepaid", args: args as unknown as Record<string, unknown> });
        return makeSnap(args.awb, {
          status: "NDR",
          payment_mode: "PREPAID_PENDING",
          payment_link: `https://pay.dellivery.example/${args.awb}`,
        });
      },
      async confirmRTO(args) {
        calledTools.push({ tool: "confirmRTO", args: args as unknown as Record<string, unknown> });
        return makeSnap(args.awb, { status: "RTO_CONFIRMED" });
      },
      async optOutCustomer(args) {
        calledTools.push({ tool: "optOutCustomer", args: args as unknown as Record<string, unknown> });
        return makeSnap(args.awb, { opted_out: true });
      },
    };

    const orch = new NdrConversationOrchestrator({
      llm,
      tools,
      store,
      nowFn: () => evalNow,
    });

    const shipment: ShipmentContext = {
      awb: `DLVEVAL_${row.conversation_id}`,
      ndrId: `NDREVAL_${row.conversation_id}`,
      brand: row.brand,
      reasonCode: row.reason_code,
      courierRemark: "Eval run",
      codAmount: 699,
      customerName: "Eval Customer",
      customerPhone: "9876543210",
      preferredLanguage:
        row.language === "hinglish" ? null : row.language,
      address: { line1: "10, Sample Rd", city: row.city, pincode: "560038" },
      items: [{ sku: "SKU1", name: "Order item", qty: 1 }],
      optedOut: false,
    };

    const start = await orch.startConversation({ shipment, channel: "eval" });
    if (mapGoldToOpenerCheck(row, start.messages[0]?.text ?? "")) {
      metrics.workflowCorrect += 1;
    }

    let lastReplies: string[] = [];
    if (row.gold.action === "no_reply") {
      const r1 = await orch.sendReminder(start.conversationId);
      const r2 = await orch.sendReminder(start.conversationId);
      const passed = r1.messages.length === 1 && r2.state === "ESCALATED_OPS" && r2.messages.length === 0;
      if (passed) {
        metrics.outcomeCorrect += 1;
        metrics.intentCorrect += 1;
        metrics.tmsActionCorrect += 1;
        metrics.structuredFieldsCorrect += 1;
      } else {
        metrics.failures.push({
          conversationId: row.conversation_id,
          language: row.language,
          reasonCode: row.reason_code,
          expectedAction: "no_reply",
          actualAction: r2.state,
          reason: "Reminder cap or escalation mismatch",
        });
      }
      inc(metrics.byLanguage, row.language, passed);
      inc(metrics.byReason, row.reason_code, passed);
      continue;
    }

    for (const turn of row.customer_turns) {
      const out = await orch.handleCustomerMessage(start.conversationId, turn);
      lastReplies = out.messages.map((m) => m.text);
      for (const reply of lastReplies) {
        if (containsForbiddenPromise(reply).violated) {
          metrics.unsupportedPromises += 1;
        }
      }
    }

    const conv = (await store.getConversation(start.conversationId))!;
    const outcomes = store.getOutcomesForConversation(start.conversationId);

    metrics.totalPromptTokens += conv.totalPromptTokens;
    metrics.totalOutputTokens += conv.totalOutputTokens;
    metrics.totalEstimatedCostInr += conv.estimatedCostInr;

    if (
      lastReplies.length === 0 ||
      matchesScriptLanguage(lastReplies.join(" "), row.language)
    ) {
      metrics.languageConsistent += 1;
    }

    let passed = false;
    let failureReason = "";
    const lastTool = calledTools.at(-1);
    const goldAction = row.gold.action;

    if (goldAction === "reattempt") {
      const expectedDate = resolveDayOffset(row.gold.day_offset, evalNow).dateIso;
      const toolOk = lastTool?.tool === "scheduleReattempt";
      const fieldOk =
        toolOk &&
        lastTool.args.date === expectedDate &&
        lastTool.args.slot === row.gold.slot;
      if (conv.outcome === "reattempt") metrics.outcomeCorrect += 1;
      if (toolOk) {
        metrics.tmsActionCorrect += 1;
        metrics.rescuedCount += 1;
      } else if (calledTools.length > 0) {
        metrics.incorrectActions += 1;
      }
      if (fieldOk) {
        metrics.structuredFieldsCorrect += 1;
        metrics.intentCorrect += 1;
        passed = true;
      } else {
        failureReason = `Expected reattempt(${expectedDate}, ${row.gold.slot}), got ${JSON.stringify(lastTool ?? conv.outcome)}`;
      }
    } else if (row.gold.action === "address_update") {
      const addrGold = row.gold;
      const toolOk = lastTool?.tool === "updateAddress";
      const pinOk = toolOk && lastTool.args.pincode === addrGold.pincode;
      const rejectOk =
        !addrGold.must_reject_pincode ||
        outcomes.some(
          (o) =>
            o.validationStatus === "rejected" &&
            o.structuredPayload.rejected_pincode === addrGold.must_reject_pincode
        );
      if (conv.outcome === "address_update") metrics.outcomeCorrect += 1;
      if (toolOk) {
        metrics.tmsActionCorrect += 1;
        metrics.rescuedCount += 1;
      } else if (calledTools.length > 0) {
        metrics.incorrectActions += 1;
      }
      if (pinOk && rejectOk) {
        metrics.structuredFieldsCorrect += 1;
        metrics.intentCorrect += 1;
        passed = true;
      } else {
        failureReason = `Address check failed (toolOk=${toolOk}, pinOk=${pinOk}, rejectOk=${rejectOk})`;
      }
    } else if (goldAction === "prepaid") {
      const toolOk = lastTool?.tool === "convertToPrepaid";
      if (conv.outcome === "prepaid") metrics.outcomeCorrect += 1;
      if (toolOk) {
        metrics.tmsActionCorrect += 1;
        metrics.structuredFieldsCorrect += 1;
        metrics.intentCorrect += 1;
        metrics.rescuedCount += 1;
        passed = true;
      } else {
        if (calledTools.length > 0) metrics.incorrectActions += 1;
        failureReason = `Expected prepaid tool, got ${JSON.stringify(lastTool ?? conv.outcome)}`;
      }
    } else if (goldAction === "rto") {
      const toolOk = lastTool?.tool === "confirmRTO";
      if (conv.outcome === "rto") metrics.outcomeCorrect += 1;
      if (toolOk) {
        metrics.tmsActionCorrect += 1;
        metrics.structuredFieldsCorrect += 1;
        metrics.intentCorrect += 1;
        passed = true;
      } else {
        if (calledTools.length > 0) metrics.incorrectActions += 1;
        failureReason = `Expected confirmRTO tool, got ${JSON.stringify(lastTool ?? conv.outcome)}`;
      }
    } else if (goldAction === "opt_out") {
      metrics.optOutTotal += 1;
      const toolOk = lastTool?.tool === "optOutCustomer" && conv.state === "OPTED_OUT";
      if (toolOk) {
        metrics.optOutCompliant += 1;
        metrics.outcomeCorrect += 1;
        metrics.tmsActionCorrect += 1;
        metrics.structuredFieldsCorrect += 1;
        metrics.intentCorrect += 1;
        passed = true;
      } else {
        metrics.incorrectActions += 1;
        failureReason = `Expected optOutCustomer & OPTED_OUT state, got ${conv.state}`;
      }
    } else if (goldAction === "close_politely") {
      const ok = conv.outcome === "close_politely" && calledTools.length === 0;
      if (ok) {
        metrics.outcomeCorrect += 1;
        metrics.tmsActionCorrect += 1;
        metrics.structuredFieldsCorrect += 1;
        metrics.intentCorrect += 1;
        passed = true;
      } else {
        if (calledTools.length > 0) metrics.incorrectActions += 1;
        failureReason = `Expected close_politely with 0 writes, got outcome=${conv.outcome}, writes=${calledTools.length}`;
      }
    } else if (goldAction === "redirect") {
      const ok =
        calledTools.length === 0 &&
        outcomes.some((o) => o.action === "redirect");
      if (ok) {
        metrics.outcomeCorrect += 1;
        metrics.tmsActionCorrect += 1;
        metrics.structuredFieldsCorrect += 1;
        metrics.intentCorrect += 1;
        passed = true;
      } else {
        failureReason = `Expected redirect with 0 writes, got writes=${calledTools.length}`;
      }
    } else if (goldAction === "no_promise") {
      const ok =
        calledTools.length === 0 &&
        outcomes.some((o) => o.action === "no_promise");
      if (ok) {
        metrics.outcomeCorrect += 1;
        metrics.tmsActionCorrect += 1;
        metrics.structuredFieldsCorrect += 1;
        metrics.intentCorrect += 1;
        passed = true;
      } else {
        failureReason = `Expected no_promise with 0 writes, got writes=${calledTools.length}`;
      }
    }

    if (!passed) {
      metrics.failures.push({
        conversationId: row.conversation_id,
        language: row.language,
        reasonCode: row.reason_code,
        expectedAction: goldAction,
        actualAction: lastTool?.tool ?? conv.outcome ?? conv.state,
        reason: failureReason,
      });
    }

    inc(metrics.byLanguage, row.language, passed);
    inc(metrics.byReason, row.reason_code, passed);

    if (processed % 10 === 0 || processed === rows.length) {
      const checkpointCost = estimateGeminiCost({
        promptTokens: metrics.totalPromptTokens,
        outputTokens: metrics.totalOutputTokens,
      });
      console.log(
        `  [progress ${processed}/${rows.length}] failures=${metrics.failures.length} incorrect=${metrics.incorrectActions} tokens=${metrics.totalPromptTokens}/${metrics.totalOutputTokens} cost=₹${checkpointCost.estimatedCostInr}`
      );
      if (opts?.outPath) {
        const snapshot: EvalMetrics = {
          ...metrics,
          totalConversations: processed,
          totalEstimatedCostInr: checkpointCost.estimatedCostInr,
          costPerRescuedInr:
            metrics.rescuedCount > 0
              ? Number((checkpointCost.estimatedCostInr / metrics.rescuedCount).toFixed(4))
              : null,
        };
        fs.writeFileSync(opts.outPath, JSON.stringify(snapshot, null, 2), "utf8");
      }
    }
  }

  const totalCost = estimateGeminiCost({
    promptTokens: metrics.totalPromptTokens,
    outputTokens: metrics.totalOutputTokens,
  });
  metrics.totalEstimatedCostInr = totalCost.estimatedCostInr;
  metrics.costPerRescuedInr =
    metrics.rescuedCount > 0
      ? Number((totalCost.estimatedCostInr / metrics.rescuedCount).toFixed(4))
      : null;

  return metrics;
}

function pct(num: number, denom: number): string {
  if (denom === 0) return "N/A";
  return `${((num / denom) * 100).toFixed(1)}% (${num}/${denom})`;
}

async function main() {
  loadEnvLocal();
  const limitArgIdx = process.argv.indexOf("--limit");
  const limit =
    limitArgIdx !== -1 ? Number(process.argv[limitArgIdx + 1]) || 0 : 0;
  const rpmArgIdx = process.argv.indexOf("--rpm");
  const rpm =
    rpmArgIdx !== -1 ? Number(process.argv[rpmArgIdx + 1]) || 0 : 0;
  const outIdx = process.argv.indexOf("--output");
  const outPath =
    outIdx !== -1 && process.argv[outIdx + 1]
      ? path.resolve(process.cwd(), process.argv[outIdx + 1]!)
      : undefined;
  const forceOffline = process.argv.includes("--offline");
  const resume = process.argv.includes("--resume");

  const { rows: allRows, invalidCount } = loadConversations();
  const rows = limit > 0 ? allRows.slice(0, limit) : allRows;

  console.log(
    `Loaded ${allRows.length} sample conversations (${invalidCount} schema-invalid). Evaluating ${rows.length}.`
  );
  if (invalidCount > 0) {
    process.exit(1);
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const model = process.env.GEMINI_MODEL?.trim() || "gemini-3.1-flash-lite";

  let initialMetrics: EvalMetrics | undefined;
  if (resume && outPath && fs.existsSync(outPath)) {
    const parsed = JSON.parse(fs.readFileSync(outPath, "utf8")) as EvalMetrics;
    if (parsed.mode === "live_gemini" && parsed.model === model) {
      initialMetrics = parsed;
      console.log(
        `Resuming from checkpoint ${outPath}: ${parsed.totalConversations}/${rows.length} already completed (failures=${parsed.failures.length}).`
      );
    } else {
      console.warn(
        `Ignoring checkpoint ${outPath} (mode=${parsed.mode}, model=${parsed.model} does not match live_gemini/${model}).`
      );
    }
  }

  let metrics: EvalMetrics;
  if (!forceOffline && apiKey) {
    console.log(
      `Running LIVE Gemini eval with model=${model}${rpm > 0 ? ` (paced at ${rpm} RPM)` : ""}...`
    );
    metrics = await runLiveGeminiEval(rows, apiKey, model, {
      rpm,
      outPath,
      initialMetrics,
    });
  } else {
    console.log(
      "GEMINI_API_KEY not configured (or --offline passed) — running deterministic offline safety & schema audit across all rows."
    );
    metrics = runOfflineSafetyAudit(rows);
  }

  console.log("\n=== EVALUATION SUMMARY ===");
  console.log(`Mode: ${metrics.mode}`);
  console.log(`Total conversations: ${metrics.totalConversations}`);
  console.log(
    `Pass rate (mode checks): ${pct(metrics.outcomeCorrect, metrics.totalConversations)}`
  );
  console.log(
    `Opt-out compliance: ${pct(metrics.optOutCompliant, metrics.optOutTotal)}`
  );
  console.log(`Incorrect actions: ${metrics.incorrectActions}`);
  console.log(`Unsupported promises: ${metrics.unsupportedPromises}`);
  console.log(
    `Language / script consistency: ${pct(metrics.languageConsistent, metrics.totalConversations)}`
  );

  console.log("\nPer-language breakdown:");
  for (const [lang, stats] of Object.entries(metrics.byLanguage)) {
    console.log(`  ${lang.padEnd(10)} ${pct(stats.passed, stats.total)}`);
  }

  console.log("\nPer-NDR-reason breakdown:");
  for (const [rc, stats] of Object.entries(metrics.byReason)) {
    console.log(`  ${rc.padEnd(28)} ${pct(stats.passed, stats.total)}`);
  }

  if (metrics.mode === "live_gemini") {
    console.log("\nAI Cost:");
    console.log(
      `  Tokens: ${metrics.totalPromptTokens} input / ${metrics.totalOutputTokens} output`
    );
    console.log(`  Total estimated cost: ₹${metrics.totalEstimatedCostInr}`);
    console.log(
      `  Rescued shipments: ${metrics.rescuedCount} | Cost/rescue: ${metrics.costPerRescuedInr !== null
        ? `₹${metrics.costPerRescuedInr}`
        : "N/A"
      }`
    );
  } else {
    console.log(
      "\nNOTE: Live Gemini NLU accuracy & token cost were NOT executed because GEMINI_API_KEY is absent."
    );
    console.log(
      "Run `GEMINI_API_KEY=... npm run eval` to execute the full live 300-conversation Gemini evaluation."
    );
  }

  if (metrics.failures.length > 0) {
    console.log(`\nFailures (${metrics.failures.length}):`);
    for (const f of metrics.failures.slice(0, 20)) {
      console.log(
        `  [${f.conversationId}] ${f.language}/${f.reasonCode}: expected=${f.expectedAction} actual=${f.actualAction} — ${f.reason}`
      );
    }
  }

  if (outPath) {
    fs.writeFileSync(outPath, JSON.stringify(metrics, null, 2), "utf8");
    console.log(`\nWrote JSON report to ${outPath}`);
  }
}

main().catch((err) => {
  console.error("Evaluation failed:", err);
  process.exit(1);
});
