import { NextResponse } from "next/server";
import { getShipmentTimelineByAwb } from "@/lib/db/ops-queries";
import { requireOpsOperator } from "@/lib/auth/ops-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ awb: string }> }
) {
  const auth = await requireOpsOperator();
  if (auth.errorResponse) return auth.errorResponse;

  const { awb } = await context.params;
  const res = await getShipmentTimelineByAwb(awb);
  if (!res.configured) {
    return NextResponse.json(
      { error: "Supabase credentials are not configured" },
      { status: 503 }
    );
  }
  if (res.error) {
    return NextResponse.json({ error: res.error }, { status: 500 });
  }
  if (!res.data.shipment) {
    return NextResponse.json({ error: "Shipment not found" }, { status: 404 });
  }

  return NextResponse.json(res.data);
}
