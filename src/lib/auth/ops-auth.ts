import "server-only";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/db/server";
import { createSupabaseAdminClient } from "@/lib/db/admin";

export interface AuthenticatedOperator {
  id: string | null;
  authUserId: string;
  email: string;
  fullName: string;
  role: string;
}

/**
 * Resolve the currently signed-in ops operator from Supabase Auth cookies.
 * Returns a 503 if Supabase isn't configured, or 401 if unauthenticated.
 */
export async function requireOpsOperator(): Promise<
  | { operator: AuthenticatedOperator; errorResponse: null }
  | { operator: null; errorResponse: NextResponse }
> {
  const admin = createSupabaseAdminClient();
  const ssr = await createSupabaseServerClient();

  if (!admin || !ssr) {
    return {
      operator: null,
      errorResponse: NextResponse.json(
        { error: "Supabase credentials are not configured" },
        { status: 503 }
      ),
    };
  }

  const {
    data: { user },
    error,
  } = await ssr.auth.getUser();

  if (error || !user) {
    return {
      operator: null,
      errorResponse: NextResponse.json(
        { error: "Operator authentication required" },
        { status: 401 }
      ),
    };
  }

  const { data: opsRow } = await admin
    .from("ops_users")
    .select("id,email,full_name,role,is_active")
    .eq("auth_user_id", user.id)
    .maybeSingle();

  if (opsRow && opsRow.is_active === false) {
    return {
      operator: null,
      errorResponse: NextResponse.json(
        { error: "Operator account is disabled" },
        { status: 403 }
      ),
    };
  }

  return {
    operator: {
      id: (opsRow?.id ?? null) as string | null,
      authUserId: user.id,
      email: (opsRow?.email ?? user.email ?? "operator") as string,
      fullName: (opsRow?.full_name ?? user.email ?? "Ops Operator") as string,
      role: (opsRow?.role ?? "operator") as string,
    },
    errorResponse: null,
  };
}
