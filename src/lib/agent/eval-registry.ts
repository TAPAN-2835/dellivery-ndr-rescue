import crypto from "node:crypto";
import { getServerEnv } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/db/admin";
import { loadBrandPolicyFromSupabase } from "@/lib/brands/supabase-provider";
import {
  DelliveryTmsClient,
  SupabaseWritebackStore,
  TmsApiError,
} from "@/lib/tms";
import { GeminiLlmProvider } from "./gemini";
import { createAgentTools } from "./tools";
import { NdrConversationOrchestrator } from "./orchestrator";
import {
  InMemoryConversationStore,
  SupabaseConversationStore,
  type ConversationStore,
} from "./store";

export interface EvalSessionEntry {
  tmsApiKey: string;
  tmsBaseUrl: string;
  awb: string;
  createdAt: number;
}

const KNOWN_TMS_SANDBOX_ORIGINS = [
  "https://em6eedf3kv.ap-south-1.awsapprunner.com",
  "https://d2fx6o52qv8n2b.cloudfront.net",
];

const ENC_PREFIX = "enc:v1:";

/**
 * In-process cache backed by AES-256-GCM encrypted `conversations.tms_key_ref`
 * in Supabase so multi-turn evaluator calls survive Vercel serverless cold starts
 * and cross-lambda routing without ever storing plaintext tenant API keys.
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

function deriveEncryptionKey(): Buffer | null {
  const secret = getServerEnv().APP_ENCRYPTION_KEY?.trim();
  if (!secret || secret.length < 16) return null;
  return crypto.createHash("sha256").update(secret).digest();
}

export function encryptEvalSession(entry: EvalSessionEntry): string | null {
  const key = deriveEncryptionKey();
  if (!key) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const plaintext = JSON.stringify(entry);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${ENC_PREFIX}${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptEvalSession(token: string): EvalSessionEntry | null {
  if (!token.startsWith(ENC_PREFIX)) return null;
  const key = deriveEncryptionKey();
  if (!key) return null;
  const parts = token.slice(ENC_PREFIX.length).split(".");
  if (parts.length !== 3) return null;
  try {
    const iv = Buffer.from(parts[0]!, "base64url");
    const tag = Buffer.from(parts[1]!, "base64url");
    const encrypted = Buffer.from(parts[2]!, "base64url");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([
      decipher.update(encrypted),
      decipher.final(),
    ]).toString("utf8");
    const parsed = JSON.parse(decrypted) as Partial<EvalSessionEntry>;
    if (!parsed.tmsApiKey || !parsed.tmsBaseUrl || !parsed.awb) return null;
    return {
      tmsApiKey: parsed.tmsApiKey,
      tmsBaseUrl: parsed.tmsBaseUrl,
      awb: parsed.awb,
      createdAt: Number(parsed.createdAt ?? Date.now()),
    };
  } catch {
    return null;
  }
}

export async function saveEvalSession(
  conversationId: string,
  entry: EvalSessionEntry
): Promise<void> {
  getEvalSessionRegistry().set(conversationId, entry);
  const supabase = createSupabaseAdminClient();
  const encrypted = encryptEvalSession(entry);
  if (supabase && encrypted) {
    await supabase
      .from("conversations")
      .update({ tms_key_ref: encrypted })
      .eq("id", conversationId);
  }
}

export async function resolveEvalSession(
  conversationId: string
): Promise<EvalSessionEntry | null> {
  const cached = getEvalSessionRegistry().get(conversationId);
  if (cached) return cached;

  const supabase = createSupabaseAdminClient();
  if (!supabase) return null;

  const { data } = await supabase
    .from("conversations")
    .select("tms_key_ref")
    .eq("id", conversationId)
    .maybeSingle();

  const ref = data?.tms_key_ref as string | null | undefined;
  if (!ref) return null;

  const decrypted = decryptEvalSession(ref);
  if (decrypted) {
    getEvalSessionRegistry().set(conversationId, decrypted);
  }
  return decrypted;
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

export function buildEvalOrchestrator(
  tmsApiKey: string,
  baseUrlOverride?: string
): {
  orchestrator: NdrConversationOrchestrator;
  tmsClient: DelliveryTmsClient;
  tmsBaseUrl: string;
} {
  const env = getServerEnv();
  if (!env.GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY is not configured");
  }

  const tmsBaseUrl = (baseUrlOverride ?? env.TMS_BASE_URL).replace(/\/+$/, "");

  const tmsClient = new DelliveryTmsClient({
    apiKey: tmsApiKey,
    baseUrl: tmsBaseUrl,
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

  return { orchestrator, tmsClient, tmsBaseUrl };
}

/**
 * Fetches an NDR by AWB from the configured TMS_BASE_URL and, on 401 UNAUTHORIZED,
 * seamlessly checks the alternate official sandbox host (App Runner <-> CloudFront).
 */
export async function resolveEvalNdrAndOrchestrator(
  awb: string,
  tmsApiKey: string
) {
  const env = getServerEnv();
  const candidates = Array.from(
    new Set([
      env.TMS_BASE_URL.replace(/\/+$/, ""),
      ...KNOWN_TMS_SANDBOX_ORIGINS,
    ])
  );

  let lastErr: unknown;
  for (let i = 0; i < candidates.length; i++) {
    const origin = candidates[i]!;
    const bundle = buildEvalOrchestrator(tmsApiKey, origin);
    try {
      const ndr = await bundle.tmsClient.getNdrByAwb(awb);
      return { ...bundle, ndr };
    } catch (err) {
      lastErr = err;
      const isAuthFailure =
        err instanceof TmsApiError && err.status === 401;
      if (!isAuthFailure || i === candidates.length - 1) {
        throw err;
      }
    }
  }
  throw lastErr;
}
