import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { buildApp } from "../src/app.ts";
import type { Transport } from "../src/tms.ts";

async function fixture(t: TestContext, shipment: Transport) {
  let clock = new Date("2026-12-21T05:00Z");
  const event = {
    awb: "S1",
    ndr_id: "N1",
    reason_code: "CUSTOMER_NOT_REACHABLE",
    address: { city: "Delhi" },
    customer: {},
  };
  const app = buildApp({
    enabled: true,
    demoKey: "fixture",
    now: () => clock,
    send: async (req) => {
      const u = new URL(req.url);
      if (u.pathname.endsWith("/ndr"))
        return Response.json({
          data: u.searchParams.get("status") === "open" ? [event] : [],
          next_page: null,
        });
      return shipment(req);
    },
  });
  t.after(() => app.close());
  const root = "/api/eval/conversations";
  const headers = { host: "localhost:3000" };
  const start = async () => {
    const result = await app.inject({
      method: "POST",
      url: root,
      headers,
      payload: { awb: event.awb, tms_api_key: "grader" },
    });
    assert.equal(result.statusCode, 200);
    return result.json().conversation_id as string;
  };
  const queue = await app.inject({ url: "/desk", headers });
  const id = queue.json().items[0].id;
  const turn = (text: string) =>
    app.inject({
      method: "POST",
      url: "/desk/action",
      headers,
      payload: { id, action: "message", text },
    });
  const inspect = async () => {
    const result = await app.inject({ url: "/desk", headers });
    const [s] = result.json().items;
    return {
      status: s.status,
      events: s.history
        .filter((m: { role: string }) => m.role === "system")
        .map((m: { text: string }) => m.text)
        .join("\n"),
    };
  };
  assert.match((await turn("tomorrow morning")).body, /2026-12-22/);
  return {
    turn,
    inspect,
    start,
    id,
    advance: (date: string) => {
      clock = new Date(date);
    },
  };
}

test("concurrent starts for one NDR share a conversation within the same tenant", async (t) => {
  const { start, id } = await fixture(t, async () =>
    assert.fail("no carrier writes before confirmation"),
  );
  const ids = await Promise.all(Array.from({ length: 16 }, start));
  assert.equal(new Set(ids).size, 1);
  assert.notEqual(ids[0], id);
});

test("concurrent confirmations survive throttling, downtime and lost carrier responses", async (t) => {
  const keys: string[] = [];
  let reads = 0;
  let committed = false;
  const { turn, inspect } = await fixture(t, async (req) => {
    if (req.method === "GET") {
      reads++;
      assert.ok(committed);
      return Response.json({
        next_attempt: { date: "2026-12-22", slot: "morning" },
      });
    }
    const key = req.headers.get("idempotency-key")!;
    assert.ok(key);
    keys.push(key);
    if (keys.length === 1)
      return new Response(null, {
        status: 429,
        headers: { "Retry-After": "0" },
      });
    if (keys.length === 2) return new Response(null, { status: 503 });
    committed = true;
    throw new TypeError("lost response");
  });
  const replies = await Promise.all(
    Array.from({ length: 16 }, () => turn("yes")),
  );
  assert.equal(replies.filter((r) => r.statusCode === 502).length, 1);
  assert.equal(replies.filter((r) => /scheduled/.test(r.body)).length, 1);
  assert.equal(reads, 1);
  assert.equal(keys.length, 4);
  assert.equal(new Set(keys).size, 1);
  const { status, events } = await inspect();
  assert.equal(status, "Closed");
  assert.match(events, /429.*503.*network.*Reconciled reattempt/s);
  assert.ok(!events.includes(keys[0]));
});

test("carrier rejection releases the recovery queue to a human without a false confirmation", async (t) => {
  let posts = 0;
  const { turn, inspect } = await fixture(t, async (req) => {
    if (req.method === "POST") posts++;
    return new Response("private carrier error", { status: 422 });
  });
  const result = await turn("yes");
  assert.equal(result.statusCode, 200);
  assert.doesNotMatch(result.body, /scheduled|private carrier/);
  assert.deepEqual((await turn("yes")).json().messages, []);
  const { status, events } = await inspect();
  assert.equal(status, "Human");
  assert.match(events, /422/);
  assert.doesNotMatch(events, /private carrier/);
  assert.equal(posts, 1);
});

test("a conflicting carrier booking after an ambiguous write is escalated and never overwritten", async (t) => {
  let posts = 0;
  const { turn, inspect } = await fixture(t, async (req) => {
    if (req.method === "POST") {
      posts++;
      throw new TypeError("lost response");
    }
    return Response.json({
      next_attempt: { date: "2026-12-22", slot: "evening" },
    });
  });
  assert.equal((await turn("yes")).statusCode, 502);
  assert.equal((await inspect()).status, "Verifying");
  assert.equal((await turn("yes")).statusCode, 200);
  assert.equal((await inspect()).status, "Human");
  assert.equal(posts, 4);
});

test("recovery checks carrier state but cannot submit an expired slot", async (t) => {
  let posts = 0,
    reads = 0;
  const { turn, advance, inspect } = await fixture(t, async (req) => {
    if (req.method === "GET") {
      reads++;
      return Response.json({ next_attempt: null });
    }
    posts++;
    return new Response(null, { status: 503 });
  });
  assert.equal((await turn("yes")).statusCode, 502);
  advance("2026-12-22T19:00Z"); // Already the next day in IST.
  assert.equal((await turn("yes")).statusCode, 200);
  const view = await inspect();
  assert.equal(view.status, "Human");
  assert.match(view.events, /Requested date has passed/);
  assert.equal(reads, 1);
  assert.equal(posts, 4);
});
