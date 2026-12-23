import test from "node:test";
import assert from "node:assert/strict";
import { verifyShipment } from "../scripts/verify-shipment.mjs";

test("shipment verifier retries safe reads and reports only recognized event counts", async () => {
  let requests = 0;
  const read = async (req) => {
    assert.equal(req.method, "GET");
    assert.equal(req.redirect, "error");
    assert.equal(req.headers.get("authorization"), "Bearer fixture");
    if (!requests++) return new Response("private failure", { status: 503 });
    return Response.json({
      address: "private",
      timeline: [
        { event: "ADDRESS_UPDATED" },
        { event: "private" },
        { event: "PAYMENT_LINK_SENT" },
        { event: "ADDRESS_UPDATED" },
      ],
    });
  };
  assert.deepEqual(await verifyShipment("TEST-1", "fixture", read), {
    ADDRESS_UPDATED: 2,
    PAYMENT_LINK_SENT: 1,
    UNRECOGNIZED: 1,
  });
  await assert.rejects(verifyShipment("../other", "fixture", read));
  assert.equal(requests, 2);
});
