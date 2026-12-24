import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { buildApp } from "../src/app.ts";
import { buildAnalytics } from "../src/analytics-app.ts";
import { Store } from "../src/store.ts";
for (const role of ["operator", "judge"]) {
  test(
    role + " can transfer a valid session once, only to analytics",
    async (t) => {
      t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
      const judge = randomUUID(),
        deskSecret = randomUUID(),
        judgeHash = createHash("sha256").update(judge).digest("hex");
      const analyticsOrigin = "https://analytics.example";
      const desk = buildApp({
        enabled: false,
        deskSecret,
        judgeHash,
        deskOrigin: "https://desk.example",
        analyticsOrigin,
      });
      const exchange = (code: string, proxied = false) =>
        desk.inject({
          method: "POST",
          url: "/internal/redeem-analytics",
          remoteAddress: "127.0.0.1",
          headers: {
            host: "127.0.0.1:3000",
            ...(proxied ? { "x-forwarded-for": "192.0.2.1" } : {}),
          },
          payload: { code },
        });
      const analytics = buildAnalytics({
        deskSecret,
        judgeHash,
        store: new Store(),
        origin: analyticsOrigin,
        deskOrigin: "https://desk.example",
        async active(parent) {
          const result = await desk.inject({
            method: "POST",
            url: "/internal/analytics-active",
            remoteAddress: "127.0.0.1",
            headers: { host: "127.0.0.1:3000" },
            payload: { parent },
          });
          return result.statusCode === 204;
        },
        resolveTenant: async () => "demo",
        redeem: async (code) => {
          const r = await exchange(code);
          if (r.statusCode !== 200) return;
          assert.equal(r.json().role, role);
          return r.json();
        },
      });
      t.after(async () => {
        await analytics.close();
        await desk.close();
      });
      const url = "/desk/open-analytics";
      assert.equal((await desk.inject({ url })).statusCode, 401);
      const login = await desk.inject({
        method: "POST",
        url: "/desk/login",
        payload: { password: role === "judge" ? judge : deskSecret },
      });
      const cookies = { desk: login.cookies[0].value };
      assert.equal((await desk.inject({ url, cookies })).statusCode, 403);
      const issue = async () => {
        const r = await desk.inject({
          url,
          cookies,
          headers: { "sec-fetch-site": "same-origin" },
        });
        assert.equal(r.statusCode, 303);
        const location = new URL(String(r.headers.location));
        assert.equal(location.origin, analyticsOrigin);
        return location.hash.slice(6);
      };
      const redeem = (code: string) =>
        analytics.inject({
          method: "POST",
          url: "/desk/session/analytics",
          payload: { code },
        });
      const code = await issue();
      assert.equal((await exchange(code, true)).statusCode, 404);
      const signed = await redeem(code);
      assert.equal(signed.statusCode, 200);
      assert.notEqual(signed.cookies[0].value, cookies.desk);
      assert.equal(
        (
          await analytics.inject({
            url: "/desk/analytics",
            cookies: { desk: signed.cookies[0].value },
          })
        ).statusCode,
        200,
      );
      assert.equal((await redeem(code)).statusCode, 401);
      const expired = await issue();
      t.mock.timers.tick(30001);
      assert.equal((await redeem(expired)).statusCode, 401);
      const revoked = await issue();
      await desk.inject({ method: "POST", url: "/desk/logout", cookies });
      assert.equal((await redeem(revoked)).statusCode, 401);
      const stale = { desk: signed.cookies[0].value };
      for (const path of ["/desk/session", "/desk/analytics"]) {
        assert.equal(
          (await analytics.inject({ url: path, cookies: stale })).statusCode,
          401,
        );
      }
      const direct = await analytics.inject({
        method: "POST",
        url: "/desk/login",
        payload: { password: judge },
      });
      const directCookies = { desk: direct.cookies[0].value };
      const logout = (origin: string) =>
        analytics.inject({
          method: "POST",
          url: "/desk/logout",
          headers: { origin },
          cookies: directCookies,
        });
      assert.equal((await logout("https://untrusted.example")).statusCode, 403);
      assert.equal(
        (
          await analytics.inject({
            url: "/desk/session",
            cookies: directCookies,
          })
        ).statusCode,
        204,
      );
      const response = await logout("https://desk.example");
      assert.equal(response.statusCode, 200);
      assert.equal(
        response.headers["access-control-allow-origin"],
        "https://desk.example",
      );
      assert.equal(
        (
          await analytics.inject({
            url: "/desk/analytics",
            cookies: directCookies,
          })
        ).statusCode,
        401,
      );
    },
  );
}
