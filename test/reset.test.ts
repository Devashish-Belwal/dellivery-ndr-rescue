import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { buildApp } from "../src/app.ts";

test("the reset route is operator-only, requires a separate token and never runs without database provisioning", async (t) => {
  const password = crypto.randomUUID(),
    judge = crypto.randomUUID();
  const app = buildApp({
    enabled: false,
    deskOrigin: "https://desk.example",
    deskSecret: password,
    judgeHash: createHash("sha256").update(judge).digest("hex"),
    demoKey: "fixture",
    send: async () => Response.json({ data: [] }),
  });
  t.after(() => app.close());
  const login = async (password: string) =>
    String(
      (
        await app.inject({
          url: "/desk/login",
          method: "POST",
          payload: { password },
        })
      ).headers["set-cookie"],
    ).split(";")[0];
  const reset = (cookie: string) =>
    app.inject({
      url: "/desk/reset",
      method: "POST",
      headers: { cookie },
      payload: { scope: "demo", confirm: "RESET DEMO" },
    });
  assert.equal((await reset("")).statusCode, 401);
  assert.equal((await reset(await login(judge))).statusCode, 403);
  assert.equal((await reset(await login(password))).statusCode, 403);
  const unsafe = buildApp({
    enabled: false,
    demoKey: "test",
    send: async () => Response.json({ data: [] }),
  });
  t.after(() => unsafe.close());
  assert.equal(
    (
      await unsafe.inject({
        method: "POST",
        url: "/desk/reset",
        headers: { host: "localhost:3000" },
      })
    ).statusCode,
    404,
  );
});
