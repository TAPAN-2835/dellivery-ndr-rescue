import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

const PAGE_SIZE = 1000;

/**
 * Fetches all rows from a Supabase table beyond PostgREST's default 1,000-row cap
 * using deterministic range pagination.
 */
export async function fetchAllRows<T = Record<string, unknown>>(
  supabase: SupabaseClient,
  table: string,
  columns: string,
  maxRows = 10_000
): Promise<{ data: T[]; error: string | null }> {
  const rows: T[] = [];
  let offset = 0;

  while (offset < maxRows) {
    const end = Math.min(offset + PAGE_SIZE - 1, maxRows - 1);
    const { data, error } = await supabase
      .from(table)
      .select(columns)
      .range(offset, end);

    if (error) {
      return { data: rows, error: error.message };
    }

    const batch = (data ?? []) as unknown as T[];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) {
      break;
    }
    offset += PAGE_SIZE;
  }

  return { data: rows, error: null };
}
