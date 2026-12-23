import test from "node:test";
import assert from "node:assert/strict";
import { Tms } from "../src/tms.ts";

test("lost success response leaves exactly one booking", async () => {
  const bookings = new Set<string>();
  let first = true;
  const client = new Tms("test", async (request) => {
    const id = request.headers.get("Idempotency-Key");
    assert.ok(id);
    bookings.add(id);
    if (first) {
      first = false;
      throw new TypeError("response lost");
    }
    return Response.json({ ok: true });
  });
  await client.write(
    "DLV1",
    "reattempt",
    { date: "2026-12-22", slot: "morning", note: "confirmed" },
    "booking-1",
  );
  assert.deepEqual([...bookings], ["booking-1"]);
});
test("reads every NDR page despite a temporary rate limit", async () => {
  let throttled = true;
  const client = new Tms("fixture", async (r) => {
    if (throttled) {
      throttled = false;
      return new Response(null, {
        status: 429,
        headers: { "Retry-After": "0" },
      });
    }
    const page = new URL(r.url).searchParams.get("page");
    return Response.json({
      data: [
        {
          awb: "A" + page,
          ndr_id: "N" + page,
          reason_code: "ADDRESS_ISSUE",
          customer: {},
          address: { city: "Delhi" },
        },
      ],
      next_page: page === "1" ? 2 : null,
    });
  });
  const ids = [];
  for await (const page of client.pages()) ids.push(page[0].awb);
  assert.deepEqual(ids, ["A1", "A2"]);
});

test("recovery recognizes a dispatched payment link without assuming settlement", async () => {
  for (const [mode, events, applied] of [
    ["PREPAID_PENDING", ["PAYMENT_LINK_SENT"], true],
    ["PREPAID_PENDING", [], false],
    ["COD", ["PAYMENT_LINK_SENT"], false],
    ["PREPAID", [], true],
  ] as const) {
    const client = new Tms("fixture", async (req) => {
      assert.equal(req.method, "GET");
      return Response.json({
        payment_mode: mode,
        timeline: events.map((event) => ({ event })),
      });
    });
    assert.equal(
      await client.applied("A1", "payment-mode", { mode: "prepaid" }),
      applied,
    );
  }
});
