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
  const response = await send(
    "https://d2fx6o52qv8n2b.cloudfront.net/v1/shipments/" +
      encodeURIComponent(awb),
    {
      method: "GET",
      redirect: "error",
      headers: { Authorization: "Bearer " + key },
      signal: AbortSignal.timeout(8000),
    },
  );
  if (!response.ok) throw Error("Carrier read failed");
  const { timeline } = await response.json();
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
    console.log(
      JSON.stringify(
        await verifyShipment(process.argv[2], process.env.DEMO_KEY),
      ),
    );
  } catch {
    console.error(
      "Shipment check unavailable. Check the reference, demo configuration and carrier availability.",
    );
    process.exitCode = 1;
  }
}
