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
