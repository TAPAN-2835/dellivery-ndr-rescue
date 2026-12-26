import "server-only";
import { createSupabaseAdminClient } from "./admin";
import {
  computeVoiceMetrics,
  type VoiceCallStatus,
  type VoiceCustomerIntent,
  type VoiceMetrics,
} from "@/lib/voice/domain";
import type { QueryResult } from "@/lib/types/database";

const EMPTY_VOICE_METRICS: VoiceMetrics = {
  initiated: 0,
  answered: 0,
  completed: 0,
  noAnswer: 0,
  busy: 0,
  failed: 0,
  responded: 0,
  conversionRatePercent: null,
};

export async function getVoiceCallMetrics(): Promise<QueryResult<VoiceMetrics>> {
  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    return { configured: false, data: EMPTY_VOICE_METRICS, error: null };
  }

  try {
    const { data, error } = await supabase
      .from("voice_call_jobs")
      .select("status,customer_intent,answered_at");

    if (error) {
      // Migration 0002 may not be applied yet; report cleanly without breaking dashboard
      return { configured: true, data: EMPTY_VOICE_METRICS, error: error.message };
    }

    return {
      configured: true,
      error: null,
      data: computeVoiceMetrics(
        (data ?? []) as Array<{
          status: VoiceCallStatus;
          customer_intent: VoiceCustomerIntent | null;
          answered_at: string | null;
        }>
      ),
    };
  } catch (err) {
    return {
      configured: true,
      data: EMPTY_VOICE_METRICS,
      error: err instanceof Error ? err.message : "Failed to load voice metrics",
    };
  }
}

export interface VoiceCallJobSummary {
  id: string;
  awb: string;
  status: string;
  language: string;
  attempts: number;
  customerIntent: string | null;
  lastError: string | null;
  answeredAt: string | null;
  updatedAt: string;
}

export async function listVoiceCallJobs(
  limit = 40
): Promise<QueryResult<VoiceCallJobSummary[]>> {
  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    return { configured: false, data: [], error: null };
  }

  try {
    const { data, error } = await supabase
      .from("voice_call_jobs")
      .select("id,awb,status,language,attempts,customer_intent,error_message,answered_at,updated_at")
      .order("updated_at", { ascending: false })
      .limit(limit);

    if (error) {
      return { configured: true, data: [], error: error.message };
    }

    return {
      configured: true,
      error: null,
      data: (data ?? []).map((row) => ({
        id: row.id as string,
        awb: row.awb as string,
        status: row.status as string,
        language: (row.language ?? "en") as string,
        attempts: Number(row.attempts ?? 0),
        customerIntent: (row.customer_intent ?? null) as string | null,
        lastError: (row.error_message ?? null) as string | null,
        answeredAt: (row.answered_at ?? null) as string | null,
        updatedAt: row.updated_at as string,
      })),
    };
  } catch (err) {
    return {
      configured: true,
      data: [],
      error: err instanceof Error ? err.message : "Failed to load voice call jobs",
    };
  }
}
