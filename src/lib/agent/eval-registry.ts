import { getServerEnv } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/db/admin";
import { loadBrandPolicyFromSupabase } from "@/lib/brands/supabase-provider";
import { DelliveryTmsClient, SupabaseWritebackStore } from "@/lib/tms";
import { GeminiLlmProvider } from "./gemini";
import { createAgentTools } from "./tools";
import { NdrConversationOrchestrator } from "./orchestrator";
import {
  InMemoryConversationStore,
  SupabaseConversationStore,
  type ConversationStore,
} from "./store";

interface EvalSessionEntry {
  tmsApiKey: string;
  awb: string;
  createdAt: number;
}

/**
 * In-process registry keeping eval-provided tenant keys strictly in server
 * memory (never persisted in plaintext or returned in API responses/logs).
 */
const globalForEval = globalThis as typeof globalThis & {
  __delliveryEvalSessions?: Map<string, EvalSessionEntry>;
  __delliveryEvalStore?: ConversationStore;
};

export function getEvalSessionRegistry(): Map<string, EvalSessionEntry> {
  if (!globalForEval.__delliveryEvalSessions) {
    globalForEval.__delliveryEvalSessions = new Map();
  }
  return globalForEval.__delliveryEvalSessions;
}

export function getEvalConversationStore(): ConversationStore {
  if (!globalForEval.__delliveryEvalStore) {
    const supabase = createSupabaseAdminClient();
    globalForEval.__delliveryEvalStore = supabase
      ? new SupabaseConversationStore(() => createSupabaseAdminClient())
      : new InMemoryConversationStore();
  }
  return globalForEval.__delliveryEvalStore;
}

export function buildEvalOrchestrator(tmsApiKey: string): {
  orchestrator: NdrConversationOrchestrator;
  tmsClient: DelliveryTmsClient;
} {
  const env = getServerEnv();
  if (!env.GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY is not configured");
  }

  const tmsClient = new DelliveryTmsClient({
    apiKey: tmsApiKey,
    baseUrl: env.TMS_BASE_URL,
    writebackStore: new SupabaseWritebackStore(() => createSupabaseAdminClient()),
    timeoutMs: 8_000,
    maxRetries: 2,
  });

  const llm = new GeminiLlmProvider({
    apiKey: env.GEMINI_API_KEY,
    model: env.GEMINI_MODEL,
  });

  const orchestrator = new NdrConversationOrchestrator({
    llm,
    tools: createAgentTools(tmsClient),
    store: getEvalConversationStore(),
    brandConfigProvider: loadBrandPolicyFromSupabase,
  });

  return { orchestrator, tmsClient };
}
