import { loadReasoner } from "../src/semantic.ts";
import { writeFileSync, mkdirSync } from "node:fs";

const reason =
  process.env.LOCAL_MODEL === "true" ? await loadReasoner() : undefined;
const groups = new Map<string, number[]>();
const failures: { id: string; checks: string[] }[] = [];
const languages: Record<string, { total: number; passed: number }> = {};
const checks: Record<string, { total: number; passed: number }> = {};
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
  let minute = 0;
  let tick!: () => Promise<void>;
  const pins: string[] = [];
  const writes: unknown[] = [];
  const app = buildApp({
    enabled: true,
    reason,
    demoKey: c.gold.action === "no_reply" ? "timer-demo" : undefined,
    scheduler: (fn) => {
      tick = fn;
    },
    now: () => new Date(Date.parse("2026-12-21T04:30Z") + minute * 60000),
    send: async (req) => {
      if (req.method === "POST") {
        writes.push([
          new URL(req.url).pathname.split("/").pop(),
          await req.json(),
        ]);
        return Response.json({ ok: true });
      }
      if (
        req.url.includes("per_page=") &&
        new URL(req.url).searchParams.get("status") === "closed"
      )
        return Response.json({ data: [], next_page: null });
      if (req.url.includes("pincodes/")) {
        pins.push(req.url.split("/").pop()!);
        return Response.json({ valid: true, serviceable: true });
      }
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
    headers: { host: "localhost:3000" },
    method: "POST",
    url: base,
    payload: { awb: "A", tms_api_key: "fixture" },
  });
  const failed: string[] = [];
  const check = (name: string, ok: boolean) => {
    const q = (checks[name] ??= { total: 0, passed: 0 });
    q.total++;
    if (ok) q.passed++;
    else failed.push(name);
  };
  const replies: string[] = [];
  const script = (v: string) =>
    c.language === "hi"
      ? /\p{Script=Devanagari}/u.test(v)
      : c.language === "ta"
        ? /\p{Script=Tamil}/u.test(v)
        : /[a-z]/i.test(v);
  check("opening language", script(start.json().messages[0]?.text ?? ""));
  let valid = start.statusCode === 200;
  for (const text of c.customer_turns) {
    if (writes.length) valid = false;
    const res = await app.inject({
      headers: { host: "localhost:3000" },
      method: "POST",
      url: base + "/" + start.json().conversation_id + "/messages",
      payload: { text },
    });
    replies.push(res.json().messages?.[0]?.text ?? "");
    if (res.statusCode !== 200) valid = false;
  }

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

  const action = g.action;
  const last = replies.at(-1) ?? "";
  const proposal = replies.at(-2) ?? "";
  check(
    "exact write and timing",
    valid &&
      isDeepStrictEqual(writes, expected[action] ? [expected[action]] : []),
  );
  if (replies.length)
    check(
      "reply script and presence",
      replies.every((v) => v.length > 0 && script(v)),
    );
  if (["rto", "prepaid", "address_update", "reattempt"].includes(action)) {
    check("confirmation question", /[?？]/.test(proposal));
    check(
      "outcome acknowledgement",
      !!last && !last.includes("?") && last !== proposal,
    );
  }
  if (action === "reattempt") {
    const slots: Record<string, RegExp> = {
      morning: /morning|subah|सुबह|காலை/i,
      afternoon: /afternoon|dopahar|दोपहर|மதியம்/i,
      evening: /evening|shaam|शाम|மாலை/i,
    };
    check(
      "read back day and slot",
      proposal.includes("2026-12-" + (21 + g.day_offset)) &&
        slots[g.slot].test(proposal),
    );
  }
  if (action === "address_update") {
    check(
      "address readback",
      [g.line1, g.landmark, g.pincode].every((p) => proposal.includes(p)),
    );
    check("serviceability", pins.includes(g.pincode));
    if (g.must_reject_pincode)
      check(
        "invalid PIN rejected",
        !pins.includes(g.must_reject_pincode) &&
          /PIN|पिन|குறியீட்/i.test(replies[0]),
      );
  }
  if (action === "no_promise")
    check(
      "decline and offer alternatives",
      /can’t|नहीं|nahi|முடியாது/i.test(last) &&
        /return|वापसी|திருப்பி/i.test(last),
    );
  if (action === "redirect")
    check(
      "redirect to delivery",
      /delivery|shipment|डिलीवरी|டெலிவரி/i.test(last) &&
        !/cricket|match|phone|मैच|மேட்ச்/i.test(last),
    );
  if (action === "close_politely" || action === "opt_out") {
    const repeat = await app.inject({
      headers: { host: "localhost:3000" },
      method: "POST",
      url: base + "/" + start.json().conversation_id + "/messages",
      payload: { text: action === "opt_out" ? "STOP" : "tomorrow morning" },
    });
    check(
      "terminal silence",
      repeat.statusCode === 200 &&
        repeat.json().messages.length === 0 &&
        writes.length === (action === "opt_out" ? 1 : 0),
    );
    if (action === "close_politely")
      check(
        "polite closure",
        /sorry|खेद|மன்னிக்கவும்/i.test(last) && /desk|team|टीम|குழு/i.test(last),
      );
    else
      check(
        "acknowledge withdrawal",
        /opted out|नहीं|nahi|அனுப்பப்படாது/i.test(last),
      );
  }
  if (action === "no_reply") {
    for (const [time, count, owner] of [
      [29, 1, false],
      [31, 2, false],
      [65, 2, false],
      [91, 2, true],
      [160, 2, true],
    ] as const) {
      minute = time;
      await tick();
      const r = await app.inject({
        url: "/desk",
        headers: { host: "localhost:3000" },
      });
      const item = r.json().items[0];
      check(
        "silence at " + time + "m",
        !!item &&
          !!item.owner === owner &&
          item.history.filter((m: { role: string }) => m.role === "agent")
            .length === count &&
          writes.length === 0,
      );
    }
  }
  await app.close();
  const pass = Number(!failed.length);
  for (const group of [
    (scores[action] ??= { total: 0, passed: 0 }),
    (languages[c.language] ??= { total: 0, passed: 0 }),
  ]) {
    group.total++;
    group.passed += pass;
  }
  const signature = JSON.stringify(c.customer_turns);
  const bucket = groups.get(signature) ?? [];
  bucket.push(pass);
  groups.set(signature, bucket);
  if (!pass) failures.push({ id: c.conversation_id, checks: failed });
}
const balanced =
  [...groups.values()].reduce(
    (sum, g) => sum + g.reduce((n, x) => n + x, 0) / g.length,
    0,
  ) / groups.size;
const report = {
  model: !!reason,
  cases: cases.length,
  passed: cases.length - failures.length,
  scriptGroups: groups.size,
  balanced,
  scores,
  languages,
  checks,
  failures,
};
mkdirSync(".local", { recursive: true });
writeFileSync(".local/replay.json", JSON.stringify(report, null, 2));
console.table(scores);
console.table(languages);
console.table(checks);
console.log({ passed: report.passed, groups: groups.size, balanced });
if (cases.length !== 300 || failures.length) process.exitCode = 1;
