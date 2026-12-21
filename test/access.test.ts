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
