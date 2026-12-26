import { z } from "zod";

const serverEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1).optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
  GEMINI_API_KEY: z.string().min(1).optional(),
  GEMINI_MODEL: z.string().min(1).default("gemini-3.1-flash-lite"),
  TMS_BASE_URL: z
    .string()
    .url()
    .default("https://em6eedf3kv.ap-south-1.awsapprunner.com"),
  TMS_API_KEY: z.string().min(1).optional(),
  ENABLE_EVAL_ENDPOINTS: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  APP_ENCRYPTION_KEY: z.string().min(16).optional(),
  TWILIO_ACCOUNT_SID: z.string().min(1).optional(),
  TWILIO_AUTH_TOKEN: z.string().min(1).optional(),
  TWILIO_PHONE_NUMBER: z.string().min(1).optional(),
});

const emptyToUndefined = (value: string | undefined) =>
  value && value.trim().length > 0 ? value.trim() : undefined;

export function getServerEnv() {
  return serverEnvSchema.parse({
    NEXT_PUBLIC_SUPABASE_URL: emptyToUndefined(
      process.env.NEXT_PUBLIC_SUPABASE_URL
    ),
    NEXT_PUBLIC_SUPABASE_ANON_KEY: emptyToUndefined(
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    ),
    SUPABASE_SERVICE_ROLE_KEY: emptyToUndefined(
      process.env.SUPABASE_SERVICE_ROLE_KEY
    ),
    GEMINI_API_KEY: emptyToUndefined(process.env.GEMINI_API_KEY),
    GEMINI_MODEL: emptyToUndefined(process.env.GEMINI_MODEL),
    TMS_BASE_URL: emptyToUndefined(process.env.TMS_BASE_URL),
    TMS_API_KEY: emptyToUndefined(process.env.TMS_API_KEY),
    ENABLE_EVAL_ENDPOINTS: emptyToUndefined(process.env.ENABLE_EVAL_ENDPOINTS),
    APP_ENCRYPTION_KEY: emptyToUndefined(process.env.APP_ENCRYPTION_KEY),
    TWILIO_ACCOUNT_SID: emptyToUndefined(process.env.TWILIO_ACCOUNT_SID),
    TWILIO_AUTH_TOKEN: emptyToUndefined(process.env.TWILIO_AUTH_TOKEN),
    TWILIO_PHONE_NUMBER: emptyToUndefined(process.env.TWILIO_PHONE_NUMBER),
  });
}

export function getPublicSupabaseEnv() {
  const url = emptyToUndefined(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const anonKey = emptyToUndefined(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  if (!url || !anonKey) return null;
  return { url, anonKey };
}

export function getIntegrationStatus() {
  const env = getServerEnv();
  return {
    supabasePublic: Boolean(
      env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    ),
    supabaseAdmin: Boolean(
      env.NEXT_PUBLIC_SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY
    ),
    gemini: Boolean(env.GEMINI_API_KEY),
    geminiModel: env.GEMINI_MODEL,
    tmsBaseUrl: env.TMS_BASE_URL,
    tmsApiKey: Boolean(env.TMS_API_KEY),
    evalEndpointsEnabled: env.ENABLE_EVAL_ENDPOINTS,
    encryptionKey: Boolean(env.APP_ENCRYPTION_KEY),
    twilioConfigured: Boolean(
      env.TWILIO_ACCOUNT_SID &&
        env.TWILIO_AUTH_TOKEN &&
        env.TWILIO_PHONE_NUMBER
    ),
  };
}
