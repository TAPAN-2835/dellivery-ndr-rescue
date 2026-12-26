import "server-only";
import { createSupabaseAdminClient } from "./admin";
import { fetchAllRows } from "./pagination";
import {
  computeAdvancedAnalytics,
  type AnalyticsConversationRecord,
  type AnalyticsFilters,
  type AnalyticsShipmentRecord,
  type AnalyticsSummary,
  type AnalyticsVoiceJobRecord,
  type AnalyticsWritebackRecord,
} from "@/lib/analytics/engine";
import type { QueryResult } from "@/lib/types/database";

const EMPTY_SUMMARY = computeAdvancedAnalytics({
  shipments: [],
  conversations: [],
  writebacks: [],
  voiceJobs: [],
});

/**
 * Fetches compact aggregated columns from PostgreSQL (never loads message
 * bodies into browser memory) and computes all 14 KPIs + financial estimates.
 */
export async function getAdvancedAnalytics(
  filters: AnalyticsFilters = {}
): Promise<QueryResult<{ summary: AnalyticsSummary; brands: string[] }>> {
  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    return {
      configured: false,
      data: { summary: EMPTY_SUMMARY, brands: [] },
      error: null,
    };
  }

  try {
    const [shipRes, convRes, wbRes, voiceRes, brandRes] = await Promise.all([
      fetchAllRows<AnalyticsShipmentRecord>(
        supabase,
        "shipments",
        "awb,ndr_id,brand_name,reason_code,attempted_at,tms_status,ndr_status,opted_out,preferred_language,address_city,address_pincode,customer_phone_masked"
      ),
      fetchAllRows<AnalyticsConversationRecord>(
        supabase,
        "conversations",
        "id,awb,language,state,control_mode,outcome,reminder_count,first_outbound_at,last_message_at,resolved_at,total_prompt_tokens,total_output_tokens,estimated_cost_inr"
      ),
      fetchAllRows<AnalyticsWritebackRecord>(
        supabase,
        "tms_writebacks",
        "awb,action,status,idempotency_key"
      ),
      fetchAllRows<AnalyticsVoiceJobRecord>(
        supabase,
        "voice_call_jobs",
        "awb,status,customer_intent,answered_at"
      ),
      supabase
        .from("brand_configs")
        .select("brand_name")
        .order("brand_name", { ascending: true }),
    ]);

    const criticalErr = shipRes.error || convRes.error || wbRes.error;
    if (criticalErr) {
      return {
        configured: true,
        data: { summary: EMPTY_SUMMARY, brands: [] },
        error: criticalErr,
      };
    }

    const summary = computeAdvancedAnalytics({
      shipments: shipRes.data,
      conversations: convRes.data,
      writebacks: wbRes.data,
      // voice_call_jobs may not exist until migration 0002 is applied
      voiceJobs: voiceRes.error ? [] : voiceRes.data,
      filters,
    });

    const brands = (brandRes.data ?? []).map((b) => b.brand_name as string);
    return { configured: true, error: null, data: { summary, brands } };
  } catch (err) {
    return {
      configured: true,
      data: { summary: EMPTY_SUMMARY, brands: [] },
      error: err instanceof Error ? err.message : "Failed to compute analytics",
    };
  }
}
