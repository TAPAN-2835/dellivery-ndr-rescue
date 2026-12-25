import { NextResponse } from "next/server";
import { getOpsConversationDetail } from "@/lib/db/ops-queries";
import { requireOpsOperator } from "@/lib/auth/ops-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireOpsOperator();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  if (!id) {
    return NextResponse.json({ error: "Missing conversation id" }, { status: 400 });
  }

  const res = await getOpsConversationDetail(id);
  if (!res.configured) {
    return NextResponse.json(
      { error: "Supabase credentials are not configured" },
      { status: 503 }
    );
  }
  if (res.error) {
    return NextResponse.json({ error: res.error }, { status: 500 });
  }
  if (!res.data) {
    return NextResponse.json(
      { error: "Conversation not found" },
      { status: 404 }
    );
  }

  return NextResponse.json(res.data);
}
