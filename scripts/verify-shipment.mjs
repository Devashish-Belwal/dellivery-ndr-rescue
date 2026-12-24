import { activeDemoKey } from "../src/demo.ts";
import { connect } from "../src/db.ts";
import { Tms } from "../src/tms.ts";
const knownEvents = new Set([
  "NDR_CREATED",
  "NDR_OPENED",
  "NDR_CLOSED",
  "NDR_RESOLVED",
  "DELIVERY_ATTEMPTED",
  "DELIVERY_FAILED",
  "DELIVERED",
  "ADDRESS_CHANGED",
  "ADDRESS_UPDATED",
  "ADDRESS_CORRECTED",
  "REATTEMPT_SCHEDULED",
  "PAYMENT_LINK_SENT",
  "PAYMENT_MODE_CHANGED",
  "PAYMENT_MODE_UPDATED",
  "RTO_CONFIRMED",
  "RTO_INITIATED",
  "OPT_OUT",
  "OPTED_OUT",
  "CUSTOMER_OPTED_OUT",
]);

// Do not emit provider data, including unknown labels and error bodies.
export async function verifyShipment(awb, key, send = fetch) {
  if (!key || typeof awb !== "string" || !/^[\w-]{1,100}$/.test(awb))
    throw Error("Configuration required");
  const { timeline } = await new Tms(key, send).shipment(awb);
  if (!Array.isArray(timeline)) throw Error("Missing timeline");
  const counts = {};
  for (const entry of timeline) {
    const label = knownEvents.has(entry?.event) ? entry.event : "UNRECOGNIZED";
    counts[label] = (counts[label] ?? 0) + 1;
  }
  return counts;
}

if (import.meta.main) {
  try {
    const db = connect();
    try {
      const key = await activeDemoKey(db, process.env.DEMO_KEY);
      console.log(JSON.stringify(await verifyShipment(process.argv[2], key)));
    } finally {
      await db.end();
    }
  } catch {
    console.error(
      "Shipment check unavailable. Check the reference, demo configuration and carrier availability.",
    );
    process.exitCode = 1;
  }
}
