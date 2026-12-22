import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { ndrEventSchema, type NdrEvent } from "../src/lib/schemas/ndr";
import { maskPhone } from "../src/lib/utils";

const BATCH_SIZE = 200;

function loadDotEnvLocal() {
  for (const filename of [".env.local", ".env"]) {
    const filePath = path.resolve(process.cwd(), filename);
    if (!fs.existsSync(filePath)) continue;
    const raw = fs.readFileSync(filePath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
      if (!(key in process.env)) {
        process.env[key] = val;
      }
    }
  }
}

function hashPhone(phone: string): string {
  const salt = process.env.APP_ENCRYPTION_KEY ?? "dellivery-pilot-phone-salt";
  return crypto
    .createHash("sha256")
    .update(`${salt}:${phone}`)
    .digest("hex");
}

function resolveDatasetPath(): string {
  const candidates = [
    path.resolve(process.cwd(), "pilot pack", "ndr_events.jsonl"),
    path.resolve(process.cwd(), "pilot-pack", "ndr_events.jsonl"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error(
    "Could not locate ndr_events.jsonl in 'pilot pack/' or 'pilot-pack/'."
  );
}

function parseNdrFile(filePath: string): { events: NdrEvent[]; invalid: number } {
  const raw = fs.readFileSync(filePath, "utf8");
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const events: NdrEvent[] = [];
  let invalid = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    try {
      const parsed = JSON.parse(line);
      const result = ndrEventSchema.safeParse(parsed);
      if (!result.success) {
        invalid += 1;
        console.error(`Row ${i + 1} failed validation:`, result.error.issues);
        continue;
      }
      events.push(result.data);
    } catch (err) {
      invalid += 1;
      console.error(`Row ${i + 1} invalid JSON:`, err);
    }
  }

  return { events, invalid };
}

async function main() {
  loadDotEnvLocal();

  const dryRun = process.argv.includes("--dry-run");
  const datasetPath = resolveDatasetPath();
  console.log(`Reading NDR dataset from: ${datasetPath}`);

  const { events, invalid } = parseNdrFile(datasetPath);
  const brands = Array.from(new Set(events.map((e) => e.brand))).sort();
  const reasonCounts = events.reduce<Record<string, number>>((acc, e) => {
    acc[e.reason_code] = (acc[e.reason_code] ?? 0) + 1;
    return acc;
  }, {});

  console.log(`Parsed ${events.length} valid events (${invalid} invalid).`);
  console.log(`Brands (${brands.length}): ${brands.join(", ")}`);
  console.log("Reason distribution:", reasonCounts);

  if (invalid > 0) {
    throw new Error(`Aborting import because ${invalid} rows failed validation.`);
  }

  if (dryRun) {
    console.log("Dry run complete — no database writes executed.");
    return;
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    console.error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Set them in .env.local or run with --dry-run."
    );
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // 1. Ensure brand_configs exist (idempotent)
  const brandRows = brands.map((brand_name) => ({
    brand_name,
    tone: "warm_concise",
    languages: ["en", "hi", "hinglish", "ta"],
  }));

  const { error: brandUpsertErr } = await supabase
    .from("brand_configs")
    .upsert(brandRows, { onConflict: "brand_name", ignoreDuplicates: true });
  if (brandUpsertErr) throw brandUpsertErr;

  const { data: brandData, error: brandFetchErr } = await supabase
    .from("brand_configs")
    .select("id,brand_name");
  if (brandFetchErr) throw brandFetchErr;

  const brandIdByName = new Map<string, string>();
  for (const row of brandData ?? []) {
    brandIdByName.set(row.brand_name as string, row.id as string);
  }

  // 2. Upsert shipments in batches (idempotent on ndr_id)
  let upsertedShipments = 0;
  let upsertedEvents = 0;

  for (let i = 0; i < events.length; i += BATCH_SIZE) {
    const chunk = events.slice(i, i + BATCH_SIZE);

    const shipmentRows = chunk.map((e) => ({
      ndr_id: e.ndr_id,
      awb: e.awb,
      source: "pilot_import",
      brand_id: brandIdByName.get(e.brand) ?? null,
      brand_name: e.brand,
      reason_code: e.reason_code,
      courier_remark: e.courier_remark,
      attempt_no: e.attempt_no,
      attempted_at: e.attempted_at,
      payment_mode: e.payment_mode,
      cod_amount: e.cod_amount,
      customer_name: e.customer.name,
      customer_phone: e.customer.phone,
      customer_phone_hash: hashPhone(e.customer.phone),
      customer_phone_masked: maskPhone(e.customer.phone),
      preferred_language: e.customer.preferred_language,
      address_line1: e.address.line1,
      address_landmark: e.address.landmark ?? null,
      address_city: e.address.city,
      address_pincode: e.address.pincode,
      items: e.items,
      tms_status: "NDR",
      ndr_status: e.status ?? "open",
      synced_at: new Date().toISOString(),
    }));

    const { data: insertedShipments, error: shipErr } = await supabase
      .from("shipments")
      .upsert(shipmentRows, { onConflict: "ndr_id" })
      .select("id,awb,ndr_id,reason_code,attempted_at");

    if (shipErr) throw shipErr;
    upsertedShipments += insertedShipments?.length ?? 0;

    // 3. Insert initial DELIVERY_FAILED timeline event idempotently
    const eventRows = (insertedShipments ?? []).map((s) => ({
      shipment_id: s.id as string,
      awb: s.awb as string,
      source: "import",
      event_type: "DELIVERY_FAILED",
      detail_masked: s.reason_code as string,
      metadata: { ndr_id: s.ndr_id, source: "pilot_pack" },
      dedupe_key: `import:${s.ndr_id}:DELIVERY_FAILED`,
      occurred_at: s.attempted_at as string,
    }));

    if (eventRows.length > 0) {
      const { error: evErr } = await supabase
        .from("shipment_events")
        .upsert(eventRows, {
          onConflict: "dedupe_key",
          ignoreDuplicates: true,
        });
      if (evErr) throw evErr;
      upsertedEvents += eventRows.length;
    }

    console.log(
      `Imported batch ${Math.floor(i / BATCH_SIZE) + 1}/${Math.ceil(events.length / BATCH_SIZE)} (${upsertedShipments}/${events.length})`
    );
  }

  console.log(
    `Import complete: ${upsertedShipments} shipments upserted, ${upsertedEvents} initial timeline events ensured.`
  );
}

main().catch((err) => {
  console.error("Import failed:", err);
  process.exit(1);
});
