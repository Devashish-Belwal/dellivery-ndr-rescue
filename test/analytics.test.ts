import { test } from "node:test";
import assert from "node:assert/strict";
import { createAnalytics } from "../src/analytics.ts";
import { Store } from "../src/store.ts";
import type { Session } from "../src/app.ts";

function seed(store: Store, changes: Partial<Session> = {}) {
  const id = String(store.memory.size);
  const session: Session = {
    id,
    version: 0,
    tenant: "demo",
    contact: "secret contact",
    key: "secret token",
    reason: "ADDRESS_ISSUE",
    brand: "secret brand",
    created: 0,
    city: "secret city",
    locale: "hi",
    awb: "secret awb " + id,
    ndr: "secret ndr " + id,
    history: [{ role: "agent", at: 0, text: "secret text" }],
    ...changes,
  };
  store.memory.set(id, session);
  return session;
}

test("NDR counts separate interventions, unique shipments, returns, open cases and carrier closures", async () => {
  const store = new Store();
  seed(store, {
    done: true,
    outcome: "address",
    resolved: 0,
    awb: "secret duplicate",
  });
  seed(store, {
    done: true,
    outcome: "reattempt",
    resolved: 120000,
    awb: "secret duplicate",
  });
  seed(store, {
    done: true,
    outcome: "payment-mode",
    resolved: 240000,
    locale: "ta",
  });
  seed(store, { done: true, outcome: "rto", resolved: 600000 });
  seed(store, { done: true, outcome: "archived", history: [] });
  seed(store, { done: true, outcome: "closed", owner: true });
  seed(store, { stopped: true, owner: true });
  seed(store, {
    owner: true,
    pending: {
      action: "reattempt",
      id: "pending",
      response: "secret",
      body: {},
    },
  });
  seed(store, {
    owner: true,
    reminded: true,
    history: [{ role: "customer", at: 10, text: "secret" }],
  });
  seed(store, {
    reason: "secret reason",
    locale: "secret language" as Session["locale"],
  });
  seed(store, { tenant: "private", outcome: "rto", done: true });
  const a = await createAnalytics(store)("demo");
  assert.equal(a.total, 10);
  assert.equal(a.interventions, 3);
  assert.equal(a.distinctInterventions, 2);
  assert.equal(a.resolved, 4);
  assert.equal(a.medianMinutes, 3);
  assert.equal(a.contacted, 8);
  assert.equal(a.replied, 1);
  assert.equal(a.reminded, 1);
  assert.deepEqual(a.status, {
    closed: 6,
    optedOut: 1,
    active: 1,
    human: 1,
    verifying: 1,
  });
  assert.deepEqual(a.outcomes, {
    reattempt: 1,
    address: 1,
    prepaid: 1,
    rto: 1,
    archived: 1,
    other: 5,
  });
  for (const groups of [a.languages, a.reasons]) {
    assert.equal(
      groups.reduce((n, g) => n + g.total, 0),
      10,
    );
    assert.equal(
      groups.reduce((n, g) => n + g.interventions, 0),
      3,
    );
  }
  assert.deepEqual(
    a.languages.find((g) => g.code === "hi"),
    { code: "hi", total: 8, interventions: 2 },
  );
  assert.doesNotMatch(JSON.stringify(a), /secret|history|awb|tenant|contact":/);
});
test("a missing or invalid duration does not skew the median or turn no data into zero", async () => {
  const store = new Store();
  const read = createAnalytics(store);
  assert.equal((await read("empty")).medianMinutes, null);
  seed(store, { done: true, outcome: "reattempt", resolved: -1000 });
  seed(store, { done: true, outcome: "rto" });
  seed(store, { done: true, outcome: "closed", resolved: 6000 });
  seed(store, { done: true, outcome: "address", resolved: 0 });
  const result = await read("demo");
  assert.equal(result.medianMinutes, 0);
  assert.equal(result.resolved, 3);
});

test("concurrent requests share one read and recheck compact projections after ten seconds", async () => {
  const store = new Store();
  const first = seed(store);
  for (let i = 1; i < 2000; i++) seed(store);
  const query = store.projectList.bind(store);
  const priorCounts: number[] = [];
  store.projectList = async (tenant, previous, project) => {
    priorCounts.push(previous.length);
    assert.doesNotMatch(JSON.stringify(previous), /secret|history|tenant/);
    return query(tenant, previous, project);
  };
  let now = 0;
  const read = createAnalytics(store, () => now);
  const batch = await Promise.all(
    Array.from({ length: 12 }, () => read("demo")),
  );
  assert.ok(batch.every((a) => a.total === 2000 && a.resolved === 0));
  Object.assign(first, {
    version: 1,
    done: true,
    outcome: "address",
    resolved: 90000,
  });
  now = 9999;
  assert.equal((await read("demo")).resolved, 0);
  now = 10000;
  const refreshed = await read("demo");
  assert.equal(refreshed.resolved, 1);
  assert.equal(refreshed.medianMinutes, 1.5);
  assert.equal(refreshed.asOf, new Date(now).toISOString());
  now = 20000;
  await read("demo");
  assert.deepEqual(priorCounts, [0, 2000, 2000]);
  assert.ok(JSON.stringify(refreshed).length < 2000);
});

test("a tenant switch isolates in-flight reads and a failed refresh is retryable", async () => {
  const store = new Store();
  seed(store);
  const query = store.projectList.bind(store);
  const gate = Promise.withResolvers<void>();
  let fail = true;
  store.projectList = async (tenant, previous, project) => {
    if (tenant === "demo") await gate.promise;
    if (tenant === "new" && fail) {
      fail = false;
      throw new Error("offline");
    }
    return query(tenant, previous, project);
  };
  const read = createAnalytics(store);
  const pending = read("demo");
  await assert.rejects(read("new"), /offline/);
  assert.equal((await read("new")).total, 0);
  gate.resolve();
  assert.equal((await pending).total, 1);
  assert.equal((await read("new")).total, 0);
});
test("versioned reads use the analytics view, reuse unchanged projections and reject mis-scoped payloads", async () => {
  const store = new Store(undefined, "analytics");
  const first = seed(store, { done: true, outcome: "address" });
  const second = seed(store);
  const removed = seed(store);
  let step = 0;
  store.db = {
    query: async (sql: string, params: unknown[]) => {
      assert.match(sql, /FROM rescue_analytics\.sessions/);
      assert.equal(params[0], "demo");
      if (step++ === 0)
        return {
          rows: [first, second, removed].map((s) => ({
            id: s.id,
            payload: store.seal(s),
          })),
        };
      if (step === 2) {
        assert.deepEqual(params.slice(1), [
          [first.id, second.id, removed.id],
          [0, 0, 0],
        ]);
        return {
          rows: [
            { id: first.id, payload: null },
            {
              id: second.id,
              payload: store.seal({
                ...second,
                version: 1,
                done: true,
                outcome: "rto",
              }),
            },
          ],
        };
      }
      assert.deepEqual(params.slice(1), [
        [first.id, second.id],
        [0, 1],
      ]);
      return {
        rows: [
          {
            id: first.id,
            payload: store.seal({ ...first, tenant: "private" }),
          },
        ],
      };
    },
  } as unknown as Store["db"];
  let now = 0;
  const read = createAnalytics(store, () => now);
  assert.equal((await read("demo")).total, 3);
  now += 10000;
  const updated = await read("demo");
  assert.equal(updated.total, 2);
  assert.equal(updated.interventions, 1);
  assert.equal(updated.resolved, 2);
  now += 10000;
  await assert.rejects(read("demo"), /tenant mismatch/);
});
