import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../src/app.ts";

const origin = "https://desk.example";
const secret = crypto.randomUUID();
const base = "/api/eval/conversations";
const post = { method: "POST" as const, remoteAddress: "127.0.0.1" };

test("proxy budgets separate visitors and ignore untrusted forwarding headers", async (t) => {
  const app = buildApp({
    enabled: false,
    deskSecret: secret,
    deskOrigin: origin,
  });
  t.after(() => app.close());
  const login = (ip: string, remoteAddress = "127.0.0.1") =>
    app.inject({
      ...post,
      remoteAddress,
      url: "/desk/login",
      headers: { "x-forwarded-for": ip },
      payload: { password: "wrong" },
    });
  for (let i = 0; i < 6; i++)
    assert.equal((await login("192.0.2.1")).statusCode, 401);
  assert.equal((await login("192.0.2.1")).statusCode, 429);
  assert.equal((await login("192.0.2.2")).statusCode, 401);
  for (let i = 0; i < 6; i++)
    assert.equal((await login("192.0.2." + i, "198.51.100.1")).statusCode, 401);
  assert.equal((await login("192.0.2.99", "198.51.100.1")).statusCode, 429);
});

test("public evaluation and private demo have disjoint conversations; PII stays out of inference", async (t) => {
  const inputs: string[] = [];
  const app = buildApp({
    enabled: true,
    deskSecret: secret,
    deskOrigin: origin,
    demoKey: "demo",
    reason: async (text) => {
      inputs.push(text);
      return "unknown";
    },
    send: async (req) =>
      Response.json({
        data: req.url.includes("status=closed")
          ? []
          : [
              {
                awb: "ABC",
                ndr_id: "N1",
                reason_code: "CUSTOMER_NOT_REACHABLE",
                customer: { phone: "5555555555" },
                address: { city: "Delhi" },
              },
            ],
      }),
  });
  t.after(() => app.close());
  const login = await app.inject({
    ...post,
    url: "/desk/login",
    payload: { password: secret },
  });
  const headers = {
    cookie: login.headers["set-cookie"]!.toString().split(";")[0],
  };
  const queue = await app.inject({ url: "/desk", headers });
  const id = queue.json().items[0].id;
  const start = (key: string) =>
    app.inject({
      ...post,
      url: base,
      payload: { awb: "ABC", tms_api_key: key },
    });
  const turn = (id: string, text: string) =>
    app.inject({
      ...post,
      url: base + "/" + id + "/messages",
      payload: { text },
    });
  assert.equal((await turn(id, "STOP")).statusCode, 404);
  assert.equal((await start("demo")).statusCode, 404);
  const grader = (await start("fixture")).json().conversation_id;
  assert.ok(grader);
  assert.equal(
    (
      await app.inject({
        ...post,
        url: "/desk/action",
        headers,
        payload: { id: grader, action: "take" },
      })
    ).statusCode,
    404,
  );
  for (const text of [
    "reach me at canary@example.test",
    "please use +91 555 555 5555",
    "my number is ९८७६५४३२१०",
    "https://example.test/private",
  ])
    assert.equal((await turn(grader, text)).statusCode, 200);
  assert.deepEqual(inputs, []);
  assert.doesNotMatch(queue.body, /5555555555|fixture/);
});
