import { NextResponse } from "next/server";
import { z } from "zod";
import {
  brandConfigUpdateSchema,
  normalizeBrandPolicy,
  renderBrandMessagePreview,
} from "@/lib/brands/config";
import { ndrReasonCodeSchema, supportedLanguageSchema } from "@/lib/schemas/ndr";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const previewSchema = z.object({
  brandName: z.string().min(1),
  language: supportedLanguageSchema,
  reasonCode: ndrReasonCodeSchema,
  config: brandConfigUpdateSchema,
});

/**
 * Safe read-only message preview for administrators editing brand settings.
 * Never calls TMS or persists any conversation/message data.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = previewSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid preview request" },
      { status: 422 }
    );
  }

  const policy = normalizeBrandPolicy({
    brand_name: parsed.data.brandName,
    ...parsed.data.config,
  });

  const message = renderBrandMessagePreview({
    policy,
    language: parsed.data.language,
    reasonCode: parsed.data.reasonCode,
  });

  return NextResponse.json({ message });
}
