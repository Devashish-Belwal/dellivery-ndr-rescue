import test from "node:test";
import assert from "node:assert/strict";
import { buildApp } from "../src/app.ts";
test("desk includes late pages, deduplicates overlap and never greets archived shipments", async (t) => {
  const app = buildApp({
    enabled: false,
    demoKey: "test",
    send: async (r) => {
      const q = new URL(r.url).searchParams;
      const closed = q.get("status") === "closed",
        first = q.get("page") === "1";
      return Response.json({
        next_page: !closed && first ? 2 : null,
        data: (closed ? [3] : first ? [1] : [1, 2]).map((i) => ({
          ndr_id: "n" + i,
          awb: "a" + i,
          reason_code: "ADDRESS_ISSUE",
          address: { city: "Delhi" },
          customer: {},
        })),
      });
    },
  });
  t.after(async () => app.close());
  const url = "/desk";
  let result = (
    await app.inject({ url, headers: { host: "localhost:3000" } })
  ).json();
  for (let n = 0; result.refreshing && n < 20; n++) {
    await new Promise((r) => setTimeout(r, 10));
    result = (
      await app.inject({ url, headers: { host: "localhost:3000" } })
    ).json();
  }
  assert.equal(result.items.length, 3);
  assert.equal(
    result.items.find((s: { awb: string }) => s.awb === "a3").history.length,
    0,
  );
});
