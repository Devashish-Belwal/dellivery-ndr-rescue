import test from "node:test";
import assert from "node:assert/strict";
import { buildApp } from "../src/app.ts";
import { gzipSync } from "node:zlib";

test("2,000-shipment queue omits transcripts, updates after takeover and loads only the selected history", async (t) => {
  const app = buildApp({
    demoKey: "fixture",
    enabled: false,
    send: async (request) => {
      const q = new URL(request.url).searchParams;
      const page = Number(q.get("page"));
      const closed = q.get("status") === "closed";
      return Response.json({
        data: closed
          ? []
          : Array.from({ length: 50 }, (_, i) => ({
              awb: "A" + (50 * page + i),
              ndr_id: "N" + (50 * page + i),
              reason_code: "CUSTOMER_NOT_REACHABLE",
              address: { city: "Delhi" },
              customer: {},
            })),
        next_page: closed || page === 40 ? null : page + 1,
      });
    },
  });
  t.after(() => app.close());
  const headers = { host: "localhost:3000" };
  const get = (url: string) => app.inject({ url, headers });
  let full = await get("/desk");
  for (let i = 0; full.json().refreshing && i < 30; i++) {
    await new Promise((r) => setTimeout(r, 10));
    full = await get("/desk");
  }
  const queue = await get("/desk?view=queue");
  const { items } = queue.json();
  assert.equal(items.length, 2000);
  assert.ok(
    items.every((row: object) => !("history" in row) && !("key" in row)),
  );
  assert.ok(items[0].contacted);
  assert.ok(queue.rawPayload.length < full.rawPayload.length * 0.8);
  t.diagnostic(
    "Full / queue bytes " +
      full.rawPayload.length +
      " / " +
      queue.rawPayload.length +
      " (gzip " +
      gzipSync(full.rawPayload).length +
      " / " +
      gzipSync(queue.rawPayload).length +
      ")",
  );
  const id = items.at(-1).id;
  const detail = "/desk?id=" + id;
  assert.equal((await get(detail)).json().history[0].role, "agent");
  assert.equal((await get("/desk?id=" + crypto.randomUUID())).statusCode, 404);
  assert.equal(
    (
      await app.inject({
        url: "/desk/action",
        method: "POST",
        headers,
        payload: { action: "take", id },
      })
    ).statusCode,
    200,
  );
  const changed = (await get("/desk?view=queue"))
    .json()
    .items.find((s: { id: string }) => s.id === id);
  assert.equal(changed.status, "Human");
  assert.ok(changed.version > items.at(-1).version);
  assert.equal(
    (await get(detail)).json().history.at(-1).text,
    "Desk took over",
  );
});
