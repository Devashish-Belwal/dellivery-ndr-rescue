import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { buildAnalytics } from "../src/analytics-app.ts";
import { Store } from "../src/store.ts";

test("analytics enforces its own secure session and fails closed across demo resets", async (t) => {
  const origin = "https://analytics.example";
  const password = randomUUID();
  let reads = 0;
  const app = buildAnalytics({
    store: new Store(),
    origin,
    deskSecret: randomUUID(),
    judgeHash: createHash("sha256").update(password).digest("hex"),
    async resolveTenant() {
      return ++reads === 1 ? "old" : "new";
    },
  });
  t.after(() => app.close());
  const url = "/desk/analytics";
  assert.equal((await app.inject({ url })).statusCode, 401);
  assert.equal(reads, 0);
  const login = await app.inject({
    url: "/desk/login",
    method: "POST",
    headers: { origin },
    payload: { password },
  });
  const cookie = login.cookies[0];
  assert.ok(cookie.httpOnly && cookie.secure && !cookie.domain);
  const cookies = { desk: cookie.value };
  assert.equal(
    (
      await app.inject({
        url,
        cookies,
        headers: { origin: "https://desk.example" },
      })
    ).statusCode,
    403,
  );
  assert.equal(
    (await app.inject({ url: url + "?tenant=grader", cookies })).statusCode,
    400,
  );
  assert.equal((await app.inject({ url, cookies })).statusCode, 503);
  const result = await app.inject({ url, cookies });
  assert.equal(result.statusCode, 200);
  assert.equal(result.json().total, 0);
  for (const path of ["/desk/reset", "/desk/action", "/desk/link"])
    assert.equal(
      (await app.inject({ method: "POST", url: path, cookies })).statusCode,
      404,
    );
});
