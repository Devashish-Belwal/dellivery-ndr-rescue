import { createHash } from "node:crypto";
import Fastify from "fastify";
import test from "node:test";
import assert from "node:assert/strict";
import { buildApp } from "../src/app.ts";
test("desk data requires login, rejects foreign origins and expires after logout", async (t) => {
  const password = crypto.randomUUID();
  const app = buildApp({
    enabled: true,
    demoKey: "fixture",
    deskSecret: password,
    send: async () => Response.json({ data: [], next_page: null }),
  });
  t.after(() => app.close());
  const host = "localhost:3000";
  const get = (cookie = "") =>
    app.inject({ url: "/desk", headers: { host, cookie } });
  assert.equal((await get()).statusCode, 401);
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/desk/login",
        headers: { host },
        payload: { publicJudge: true },
      })
    ).statusCode,
    401,
  );
  const login = (secret: string, origin = "http://localhost:3000") =>
    app.inject({
      url: "/desk/login",
      method: "POST",
      headers: { host, origin },
      payload: { password: secret },
    });
  assert.equal((await login(password, "https://example.org")).statusCode, 403);
  assert.equal((await login("wrong")).statusCode, 401);
  const ok = await login(password);
  assert.equal(ok.statusCode, 200);
  assert.match(String(ok.headers["set-cookie"]), /HttpOnly.*SameSite=Strict/i);
  const cookie = String(ok.headers["set-cookie"]).split(";")[0];
  assert.equal((await get(cookie)).statusCode, 200);
  await app.inject({
    method: "POST",
    url: "/desk/logout",
    headers: { host, cookie },
  });
  assert.equal((await get(cookie)).statusCode, 401);
  for (let i = 0; i < 6; i++) await login("wrong");
  assert.equal((await login("wrong")).statusCode, 429);
});
test("judge can inspect the sandbox but cannot revoke customer passes", async (t) => {
  const password = crypto.randomUUID();
  const customer = Fastify();
  t.after(() => customer.close());
  const app = buildApp({
    customer,
    deskOrigin: "https://desk.example",
    enabled: true,
    demoKey: "fixture",
    deskSecret: crypto.randomUUID(),
    judgeHash: createHash("sha256").update(password).digest("hex"),
    send: async () => Response.json({ data: [], next_page: null }),
  });
  t.after(() => app.close());
  const login = await app.inject({
    method: "POST",
    url: "/desk/login",
    payload: { password },
  });
  assert.equal(login.statusCode, 200);
  const headers = { cookie: String(login.headers["set-cookie"]).split(";")[0] };
  assert.equal(
    (await app.inject({ url: "/desk", headers })).json().role,
    "judge",
  );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/desk/revoke",
        headers,
        payload: { id: crypto.randomUUID() },
      })
    ).statusCode,
    403,
  );
});

test("public demo sign-in grants only judge permissions", async (t) => {
  const customer = Fastify();
  t.after(() => customer.close());
  const app = buildApp({
    customer,
    enabled: false,
    deskOrigin: "https://desk.example",
    demoKey: "fixture",
    deskSecret: crypto.randomUUID(),
    publicJudge: true,
    send: async () => Response.json({ data: [], next_page: null }),
  });
  t.after(() => app.close());
  const login = (payload: object) =>
    app.inject({ method: "POST", url: "/desk/login", payload });
  assert.equal(
    (await login({ publicJudge: true, role: "operator" })).statusCode,
    401,
  );
  const result = await login({ publicJudge: true });
  assert.equal(result.statusCode, 200);
  const cookies = { desk: result.cookies[0].value };
  assert.equal(
    (await app.inject({ url: "/desk", cookies })).json().role,
    "judge",
  );
  for (const url of ["/desk/reset", "/desk/revoke"])
    assert.equal(
      (await app.inject({ method: "POST", url, cookies })).statusCode,
      403,
    );
});
