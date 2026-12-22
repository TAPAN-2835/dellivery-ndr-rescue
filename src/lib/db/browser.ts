"use client";

import { createBrowserClient } from "@supabase/ssr";
import { getPublicSupabaseEnv } from "@/lib/env";

/**
 * Browser-side Supabase client. Uses ONLY the public anon key and enforces RLS.
 * Returns null when Supabase public env vars are not configured yet.
 */
export function createSupabaseBrowserClient() {
  const env = getPublicSupabaseEnv();
  if (!env) return null;
  return createBrowserClient(env.url, env.anonKey);
}
