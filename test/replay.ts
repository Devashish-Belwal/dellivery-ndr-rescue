import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { buildApp } from "../src/app.ts";
const cases = readFileSync(".local/pilot/sample_conversations.jsonl", "utf8")
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line));
const scores: Record<string, { total: number; passed: number }> = {};
const base = "/api/eval/conversations";
for (const c of cases) {
  const writes: unknown[] = [];
  const app = buildApp({
    enabled: true,
    now: () => new Date("2026-12-21T04:30Z"),
    send: async (req) => {
      if (req.method === "POST") {
        writes.push([
          new URL(req.url).pathname.split("/").pop(),
          await req.json(),
        ]);
        return Response.json({ ok: true });
      }
      if (req.url.includes("pincodes/"))
        return Response.json({ valid: true, serviceable: true });
      return Response.json({
        data: [
          {
            awb: "A",
            ndr_id: "N",
            customer: { preferred_language: c.language },
            reason_code: c.reason_code,
            address: { city: c.city },
          },
        ],
      });
    },
  });
  const start = await app.inject({
    method: "POST",
    url: base,
    payload: { awb: "A", tms_api_key: "fixture" },
  });
  let valid = start.statusCode === 200;
  for (const text of c.customer_turns) {
    if (writes.length) valid = false;
    const res = await app.inject({
      method: "POST",
      url: base + "/" + start.json().conversation_id + "/messages",
      payload: { text },
    });
    if (res.statusCode !== 200) valid = false;
  }
  await app.close();
  const g = c.gold;
  const expected: Record<string, unknown> = {
    reattempt: [
      "reattempt",
      {
        slot: g.slot,
        date: "2026-12-" + (21 + g.day_offset),
        note: "Customer confirmed",
      },
    ],
    address_update: [
      "address",
      {
        line1: g.line1,
        landmark: g.landmark,
        city: c.city,
        pincode: g.pincode,
      },
    ],
    rto: ["rto", { reason: "Customer confirmed return" }],
    prepaid: ["payment-mode", { mode: "prepaid" }],
    opt_out: ["opt-out", {}],
  };
  const score = (scores[g.action] ??= { total: 0, passed: 0 });
  score.total++;
  if (
    valid &&
    isDeepStrictEqual(writes, expected[g.action] ? [expected[g.action]] : [])
  )
    score.passed++;
  else console.error(c.conversation_id);
}
console.table(scores);
if (
  cases.length !== 300 ||
  Object.values(scores).some((x) => x.total !== x.passed)
)
  process.exitCode = 1;
