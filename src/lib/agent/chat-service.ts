import { getServerEnv } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/db/admin";
import { loadBrandPolicyFromSupabase } from "@/lib/brands/supabase-provider";
import {
  getEvalConversationStore,
  getEvalSessionRegistry,
  resolveEvalSession,
} from "./eval-registry";
import { GeminiLlmProvider } from "./gemini";
import { NdrConversationOrchestrator } from "./orchestrator";
import { createAgentTools } from "./tools";
import { DelliveryTmsClient, SupabaseWritebackStore } from "@/lib/tms";
import {
  getProcessedClientMessageCache,
  serializeChatConversation,
  type PublicChatConversation,
  type PublicChatMessage,
} from "./chat-dto";

export {
  getProcessedClientMessageCache,
  serializeChatConversation,
  type PublicChatConversation,
  type PublicChatMessage,
};

export function resolveTmsKeyForConversation(conversationId: string): string | null {
  const evalEntry = getEvalSessionRegistry().get(conversationId);
  if (evalEntry?.tmsApiKey) return evalEntry.tmsApiKey;
  return getServerEnv().TMS_API_KEY ?? null;
}

/**
 * Load a persisted conversation from Supabase (or shared in-memory eval store
 * when Supabase is unconfigured).
 */
export async function loadPublicChatConversation(
  conversationId: string
): Promise<PublicChatConversation | null> {
  const store = getEvalConversationStore();
  const conv = await store.getConversation(conversationId);
  if (!conv) return null;
  const messages = await store.getMessages(conversationId);
  return serializeChatConversation(conv, messages);
}

/**
 * Construct the shared NdrConversationOrchestrator for customer chat turns.
 * Uses the EXACT same orchestrator, tools, and Gemini provider as eval routes.
 */
export async function buildChatOrchestrator(conversationId: string): Promise<{
  orchestrator: NdrConversationOrchestrator;
}> {
  const env = getServerEnv();
  if (!env.GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY is not configured");
  }
  const evalSession = await resolveEvalSession(conversationId);
  const tmsApiKey = evalSession?.tmsApiKey ?? resolveTmsKeyForConversation(conversationId);
  const tmsBaseUrl = evalSession?.tmsBaseUrl ?? env.TMS_BASE_URL;
  if (!tmsApiKey) {
    throw new Error(
      "TMS_API_KEY is not configured for this conversation"
    );
  }

  const tmsClient = new DelliveryTmsClient({
    apiKey: tmsApiKey,
    baseUrl: tmsBaseUrl,
    writebackStore: new SupabaseWritebackStore(() => createSupabaseAdminClient()),
    timeoutMs: 10_000,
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

  return { orchestrator };
}
