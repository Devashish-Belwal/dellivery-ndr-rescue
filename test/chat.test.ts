import test from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import { buildApp } from "../src/app.ts";
test("customer passes have one shipment, no operator controls, expire and reject edits", async (t) => {
  let clock = 0;
  const chat = Fastify();
  const app = buildApp({
    enabled: true,
    customer: chat,
    demoKey: "sandbox",
    now: () => new Date(clock),
    send: async (request) =>
      new URL(request.url).searchParams.get("status") === "closed"
        ? Response.json({ data: [] })
        : Response.json({
            data: [
              {
                awb: "A1",
                ndr_id: "N1",
                reason_code: "ADDRESS_ISSUE",
                address: { city: "Delhi" },
                customer: {},
              },
            ],
          }),
  });
  t.after(async () => {
    await app.close();
    await chat.close();
  });
  const queue = await app.inject({
    headers: { host: "localhost:3000" },
    url: "/desk",
  });
  const id = queue.json().items[0].id;
  const link = await app.inject({
    headers: { host: "localhost:3000" },
    url: "/desk/link",
    method: "POST",
    payload: { id },
  });
  assert.equal(link.statusCode, 200);
  const { token } = link.json();
  const read = (value: string, text?: string) =>
    chat.inject({
      url: "/chat",
      method: "POST",
      payload: { token: value, text },
    });
  assert.equal((await chat.inject("/desk")).statusCode, 404);
  assert.equal((await read(token + "a")).statusCode, 403);
  const ok = await read(token, "kal subah");
  assert.equal(ok.statusCode, 200);
  assert.match(ok.body, /subah/);
  assert.ok(!ok.body.includes(id) && !ok.body.includes("sandbox"));
  const change = await chat.inject({
    url: "/chat",
    method: "POST",
    payload: { token, language: "ta" },
  });
  assert.equal(change.json().locale, "ta");
  assert.match(change.json().messages.at(-1).text, /காலை/);
  const revoke = await app.inject({
    method: "POST",
    url: "/desk/revoke",
    headers: { host: "localhost:3000" },
    payload: { id },
  });
  assert.equal(revoke.statusCode, 200);
  assert.equal((await read(token)).statusCode, 403);
  const replacement = (
    await app.inject({
      method: "POST",
      url: "/desk/link",
      headers: { host: "localhost:3000" },
      payload: { id },
    })
  ).json().token;
  assert.equal((await read(replacement)).statusCode, 200);
  clock += 25 * 3600000;
  assert.equal((await read(replacement)).statusCode, 403);
});
