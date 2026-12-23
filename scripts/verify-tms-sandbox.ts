import {
  createSandboxTenant,
  DelliveryTmsClient,
  InMemoryWritebackStore,
} from "../src/lib/tms";

function getNextValidIstDate(offsetDays = 1): string {
  const istMs = Date.now() + 5.5 * 60 * 60 * 1000;
  const d = new Date(istMs);
  d.setUTCDate(d.getUTCDate() + offsetDays);
  if (d.getUTCDay() === 0) {
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return d.toISOString().slice(0, 10);
}

async function main() {
  const baseUrl =
    process.env.TMS_BASE_URL ?? "https://d2fx6o52qv8n2b.cloudfront.net";

  let apiKey = process.env.TMS_API_KEY?.trim();
  if (!apiKey) {
    console.log("No TMS_API_KEY in env — creating isolated sandbox tenant...");
    const tenant = await createSandboxTenant("dellivery-phase3-verify", {
      baseUrl,
    });
    apiKey = tenant.api_key;
    console.log(
      `Created sandbox tenant=${tenant.tenant_id} (seeded ${tenant.ndr_events} NDR events; key redacted).`
    );
  }

  const store = new InMemoryWritebackStore();
  const client = new DelliveryTmsClient({
    apiKey,
    baseUrl,
    writebackStore: store,
    logger: {
      warn: (msg, meta) => console.log(`[retry] ${msg}`, meta),
    },
  });

  // 1. Real paginated read
  const page1 = await client.listNdrs({ status: "open", page: 1, perPage: 2 });
  console.log(
    `1. GET /v1/ndr page=1 -> count=${page1.data.length}, total=${page1.total}, next_page=${page1.next_page}`
  );

  // 2. Real AWB lookup & shipment read
  const sampleAwb = page1.data[0]!.awb;
  const byAwb = await client.getNdrByAwb(sampleAwb);
  console.log(
    `2. GET /v1/ndr?awb=${sampleAwb} -> status=${byAwb?.status ?? "unknown"}, reason=${byAwb?.reason_code}`
  );

  // 3. Real pincode check (valid & unserviceable)
  const goodPin = await client.checkPincode("560038");
  const badPin = await client.checkPincode("999999");
  console.log(
    `3. GET /v1/pincodes -> 560038=${JSON.stringify(goodPin)}, 999999=${JSON.stringify(badPin)}`
  );

  // 4. Create fresh synthetic NDR and execute real idempotent writes
  const ndr = await client.createSandboxNdr({
    reason_code: "CUSTOMER_NOT_REACHABLE",
    language: "en",
    customer_name: "Phase3 Verify",
  });
  const date = getNextValidIstDate(1);
  console.log(`4. POST /v1/sandbox/ndr -> awb=${ndr.awb}`);

  const re1 = await client.scheduleReattempt(ndr.awb, {
    date,
    slot: "morning",
    note: "Phase 3 live verification",
  });
  const re2 = await client.scheduleReattempt(ndr.awb, {
    date,
    slot: "morning",
    note: "Phase 3 live verification",
  });
  console.log(
    `5. POST /reattempt -> status=${re1.snapshot.status}, key=${re1.idempotencyKey}, deduped_on_2nd=${re2.deduplicated}, verified_readback=${re1.verifiedViaReadback}`
  );

  const addr = await client.updateAddress(ndr.awb, {
    line1: "Flat 302, Shanti Apartments",
    landmark: "SBI ATM",
    city: "Bengaluru",
    pincode: "560038",
  });
  console.log(
    `6. POST /address -> pincode=${addr.snapshot.address.pincode}, city=${addr.snapshot.address.city}`
  );

  const pay = await client.convertToPrepaid(ndr.awb);
  console.log(
    `7. POST /payment-mode -> mode=${pay.snapshot.payment_mode}, link=${pay.snapshot.payment_link}`
  );

  const rto = await client.confirmRto(ndr.awb, {
    reason: "Phase 3 verification complete",
  });
  console.log(`8. POST /rto -> status=${rto.snapshot.status}`);

  const finalShipment = await client.getShipment(ndr.awb);
  console.log(
    `9. Final timeline (${finalShipment.timeline.length} events):`,
    finalShipment.timeline.map((e) => e.event)
  );
  console.log(`10. Writeback ledger records: ${store.listAll().length}`);
}

main().catch((err) => {
  console.error("Sandbox verification failed:", err);
  process.exit(1);
});
