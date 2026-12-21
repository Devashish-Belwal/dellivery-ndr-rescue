import test from "node:test";
import assert from "node:assert/strict";
import { buildApp } from "../src/app.ts";
import { connect } from "../src/db.ts";
test("restart after lost response preserves one confirmed booking", async (t) => {
  const db = connect();
  const keys = new Set<string>();
  const id = crypto.randomUUID();
  let offline = true;
  const open = () =>
    buildApp({
      enabled: true,
      db,
      workerKey: "test",
      now: () => new Date("2026-12-21T05:00Z"),
      send: async (r) => {
        if (r.method === "POST") {
          keys.add(r.headers.get("idempotency-key")!);
          if (offline) throw new TypeError("response lost");
          return Response.json({ ok: true });
        }
        if (r.url.includes("shipments")) return Response.json({ timeline: [] });
        return Response.json({
          data: [
            {
              awb: id,
              ndr_id: id,
              reason_code: "CUSTOMER_NOT_REACHABLE",
              address: { city: "Delhi" },
              customer: {},
            },
          ],
        });
      },
    });
  let app = open();
  t.after(async () => {
    await app.close();
    await db.end();
  });
  const url = "/api/eval/conversations";
  const start = await app.inject({
    url,
    method: "POST",
    payload: { awb: id, tms_api_key: "test" },
  });
  const turn = (text: string) =>
    app.inject({
      url: url + "/" + start.json().conversation_id + "/messages",
      method: "POST",
      payload: { text },
    });
  await turn("tomorrow morning");
  assert.equal((await turn("yes")).statusCode, 502);
  await app.close();
  offline = false;
  app = open();
  assert.match((await turn("yes")).body, /scheduled/);
  assert.equal(keys.size, 1);
});
test("silent customer moves to a human after the reminder window", async (t) => {
  const db = connect();
  const id = crypto.randomUUID();
  let time = Date.now() - 95 * 60000;
  const app = buildApp({
    enabled: true,
    db,
    workerKey: "silent-fixture",
    now: () => new Date(time),
    tickMs: 500,
    send: async () =>
      Response.json({
        data: [
          {
            awb: id,
            ndr_id: id,
            reason_code: "CUSTOMER_NOT_REACHABLE",
            address: { city: "Delhi" },
            customer: {},
          },
        ],
      }),
  });
  t.after(async () => {
    await app.close();
    await db.end();
  });
  const url = "/api/eval/conversations";
  const start = await app.inject({
    method: "POST",
    url,
    payload: { awb: id, tms_api_key: "silent-fixture" },
  });
  time = Date.now();
  await new Promise((resolve) => setTimeout(resolve, 4200));
  const result = await app.inject({
    method: "POST",
    url: url + "/" + start.json().conversation_id + "/messages",
    payload: { text: "tomorrow morning" },
  });
  assert.deepEqual(result.json().messages, []);
});
