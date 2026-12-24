// Disposable local cluster only. Never consumes DATABASE_URL.
import { execFileSync } from "node:child_process";
import {
  readFileSync,
  writeFileSync,
  unlinkSync,
  mkdtempSync,
  rmSync,
} from "node:fs";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import Fastify from "fastify";
import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../src/app.ts";
import { provisionReset, activeDemoKey } from "../src/demo.ts";

test("atomic resets on isolated PostgreSQL preserve evaluator by default and rotate the active sandbox", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "rescue-reset-")),
    pw = join(dir, "auth"),
    data = join(dir, "db");
  const password = randomBytes(32).toString("hex"),
    token = randomBytes(32).toString("base64url");
  process.env.DATA_KEY = randomBytes(32).toString("hex");
  const run = (name: string, args: string[]) =>
    execFileSync(name, args, { stdio: "ignore", windowsHide: true });
  writeFileSync(pw, password, { flag: "wx", mode: 0o600 });
  run("initdb", [
    "-D",
    data,
    "-U",
    "pilot",
    "-A",
    "scram-sha-256",
    "--pwfile=" + pw,
    "-E",
    "UTF8",
    "--locale=C",
  ]);
  unlinkSync(pw);
  run("pg_ctl", [
    "-D",
    data,
    "-l",
    join(dir, "pg.log"),
    "-o",
    "-h 127.0.0.1 -p 54911",
    "-w",
    "start",
  ]);
  const options = {
    host: "127.0.0.1",
    port: 54911,
    database: "postgres",
    password,
  };
  const owner = new pg.Pool({ ...options, user: "pilot" }),
    db = new pg.Pool({ ...options, user: "rescue_runtime" });
  t.after(async () => {
    await db.end();
    await owner.end();
    run("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]);
    rmSync(dir, { recursive: true });
  });
  await owner.query(readFileSync("src/migrate.ts", "utf8").split("`")[1]);
  await owner.query(
    "CREATE ROLE rescue_runtime LOGIN PASSWORD '" +
      password +
      "';GRANT USAGE ON SCHEMA rescue TO rescue_runtime;GRANT SELECT,INSERT,UPDATE ON rescue.sessions TO rescue_runtime",
  );
  await provisionReset(owner, "original", token);
  assert.equal(await activeDemoKey(db, "original"), "original");
  const customer = Fastify();
  let created = 0,
    partial = true,
    latePending = false;
  const app = buildApp({
    db,
    enabled: true,
    deskOrigin: "https://desk.example",
    deskSecret: password,
    customer,
    demoKey: "original",
    tickMs: 999999,
    send: async (req) => {
      const u = new URL(req.url);
      if (req.method === "POST") {
        assert.equal(u.pathname, "/v1/sandbox/tenants");
        created++;
        await new Promise((r) => setTimeout(r, 80));
        return Response.json({ api_key: "new" + created });
      }
      if (u.searchParams.get("status") === "closed")
        return Response.json({ data: [] });
      const page = Number(u.searchParams.get("page") || 1);
      const fresh = req.headers.get("Authorization")?.startsWith("Bearer new");
      if (latePending && page === 40)
        await owner.query("UPDATE rescue.sessions SET pending=true");
      return Response.json({
        data: Array.from({ length: fresh ? 50 : 1 }, (_, i) => ({
          awb: "A" + (page * 50 + i),
          ndr_id: "N" + (page * 50 + i),
          customer: {},
          reason_code: "CUSTOMER_NOT_REACHABLE",
          address: { city: "Delhi" },
        })),
        next_page: fresh && !partial && page < 40 ? page + 1 : null,
      });
    },
  });
  t.after(async () => {
    await app.close();
    await customer.close();
  });
  const post = { method: "POST" as const };
  const login = async () =>
    String(
      (await app.inject({ ...post, url: "/desk/login", payload: { password } }))
        .headers["set-cookie"],
    ).split(";")[0];
  let cookie = await login();
  const read = async () =>
    (await app.inject({ url: "/desk", headers: { cookie } })).json();
  while ((await read()).refreshing) await new Promise((r) => setTimeout(r, 5));
  const old = (await read()).items[0].id;
  const pass = async (id: string) =>
    (
      await app.inject({
        ...post,
        url: "/desk/link",
        payload: { id },
        headers: { cookie },
      })
    ).json().token;
  const chat = async (token: string) =>
    customer.inject({ ...post, url: "/chat", payload: { token } });
  const oldPass = await pass(old);
  assert.equal((await chat(oldPass)).statusCode, 200);
  const base = "/api/eval/conversations";
  const grader = (
    await app.inject({
      ...post,
      url: base,
      payload: { awb: "A50", tms_api_key: "grader" },
    })
  ).json().conversation_id;
  assert.ok(grader);
  const url = "/desk/reset";
  const preview = async () =>
    (
      await app.inject({ url, headers: { cookie, "x-reset-token": token } })
    ).json();
  const first = await preview();
  assert.equal(first.total, 2);
  const reset = (
    scope = "demo",
    generation = first.generation,
    confirm = "RESET " + scope.toUpperCase(),
    secret = token,
  ) =>
    app.inject({
      ...post,
      url,
      headers: { cookie, "x-reset-token": secret },
      payload: { scope, generation, confirm },
    });
  assert.equal(
    (await reset("all", first.generation, "RESET DEMO")).statusCode,
    400,
  );
  assert.equal(
    (await reset("demo", first.generation, "RESET DEMO", "a".repeat(43)))
      .statusCode,
    403,
  );
  assert.equal(created, 0);
  assert.equal((await reset()).statusCode, 502);
  assert.equal((await read()).items[0].id, old);
  partial = false;
  latePending = true;
  assert.equal((await reset()).statusCode, 409);
  assert.equal((await preview()).total, 2);
  assert.equal((await reset()).statusCode, 409);
  await owner.query("UPDATE rescue.sessions SET pending=false");
  latePending = false;
  const replies = await Promise.all([reset(), reset()]);
  assert.deepEqual(replies.map((x) => x.statusCode).sort(), [200, 409]);
  assert.equal(created, 3);
  assert.equal(
    (await app.inject({ url: "/desk", headers: { cookie } })).statusCode,
    401,
  );
  cookie = await login();
  assert.equal((await reset()).statusCode, 409);
  const next = await preview();
  assert.equal(next.demo, 2000);
  assert.equal(next.total, 2001);
  assert.equal(await activeDemoKey(db, "original"), "new3");
  assert.equal((await chat(oldPass)).statusCode, 403);
  const rows = (await read()).items;
  assert.ok(rows.every((s: { status: string }) => s.status === "Active"));
  assert.equal((await chat(await pass(rows[0].id))).statusCode, 200);
  assert.equal((await reset("all", next.generation)).statusCode, 200);
  cookie = await login();
  assert.equal((await preview()).total, 2000);
  assert.equal(
    (
      await app.inject({
        ...post,
        url: base + "/" + grader + "/messages",
        payload: { text: "hello" },
      })
    ).statusCode,
    404,
  );
  assert.equal(await activeDemoKey(db, "original"), "new4");
  await assert.rejects(db.query("DELETE FROM rescue.sessions WHERE false"), {
    code: "42501",
  });
  if (process.env.RESET_BROWSER) {
    await app.close();
    const { checkResetUI } = await import("./reset-ui.ts");
    await checkResetUI(db, password, token, "new4");
  }
});
