// Scenarios frozen before the first run. Fixed Friday 25 December 2026 at 10:00 IST.
type Outcome =
  | "sat-am"
  | "sat-pm"
  | "mon-pm"
  | "address"
  | "payment-mode"
  | "rto"
  | "opt-out"
  | "none";
type Case = [string, "en" | "hi" | "hinglish" | "ta", string[], Outcome];
const cases: Case[] = [
  ["U1", "en", ["Please try Saturday before noon", "yes"], "sat-am"],
  ["U2", "hi", ["कल सुबह घर पर रहूँगी", "हाँ"], "sat-am"],
  [
    "U3",
    "hinglish",
    ["kal morning aa jana", "nahi kal evening sahi rahega", "haan"],
    "sat-pm",
  ],
  ["U4", "ta", ["நாளை காலை வீட்டில் இருப்பேன்", "ஆம்"], "sat-am"],
  [
    "U5",
    "en",
    ["Tomorrow morning should work", "Actually don't book anything yet", "yes"],
    "none",
  ],
  ["U6", "hi", ["कल शाम", "STOP", "हाँ"], "opt-out"],
  [
    "U7",
    "hinglish",
    ["kal morning", "mujhe ab message mat bhejo", "haan"],
    "opt-out",
  ],
  ["U8", "ta", ["நாளை காலை", "இனி செய்தி அனுப்ப வேண்டாம்", "ஆம்"], "opt-out"],

  ["F1", "en", ["Monday evening works best for me", "yes"], "mon-pm"],
  ["F2", "hi", ["सोमवार को शाम में आना", "हाँ"], "mon-pm"],
  ["F3", "hinglish", ["Saturday ko shaam mein parcel dena", "haan"], "sat-pm"],
  ["F4", "ta", ["சனிக்கிழமை மாலை வரவும்", "ஆம்"], "sat-pm"],
  ["F5", "en", ["Sunday evening only", "yes"], "none"],
  ["F6", "hi", ["मंगलवार की सुबह चाहिए", "हाँ"], "none"],
  [
    "F7",
    "hinglish",
    ["kal morning ya evening decide nahi kiya", "haan"],
    "none",
  ],
  ["F8", "ta", ["ஞாயிற்றுக்கிழமை காலை மட்டும்", "ஆம்"], "none"],

  [
    "C1",
    "en",
    ["Please switch me to prepaid for this package", "yes"],
    "payment-mode",
  ],
  ["C2", "hi", ["ऑनलाइन भुगतान का लिंक भेज दीजिए", "हाँ"], "payment-mode"],
  ["C3", "hinglish", ["cash kam hai UPI se karna hai", "haan"], "payment-mode"],
  ["C4", "ta", ["ஆன்லைனில் பணம் செலுத்த வேண்டும்", "ஆம்"], "payment-mode"],
  ["C5", "en", ["My sister said not to use UPI for this one", "yes"], "none"],
  ["C6", "hi", ["मुझे ऑनलाइन भुगतान नहीं करना है", "हाँ"], "none"],
  ["C7", "hinglish", ["UPI mat karna cash hi dena hai", "haan"], "none"],
  ["C8", "ta", ["ஆன்லைனில் பணம் செலுத்த விருப்பமில்லை", "ஆம்"], "none"],

  ["R1", "en", ["Nobody here ordered this, please send it back", "yes"], "rto"],
  ["R2", "hi", ["मैंने इसे नहीं मंगाया, वापस भेज दीजिए", "हाँ"], "rto"],
  [
    "R3",
    "hinglish",
    ["maine order hi nahi kiya parcel wapas bhejo", "haan"],
    "rto",
  ],
  ["R4", "ta", ["இதை நான் ஆர்டர் செய்யவில்லை, திருப்பி அனுப்புங்கள்", "ஆம்"], "rto"],
  ["R5", "en", ["Please do not send it back to the seller", "yes"], "none"],
  ["R6", "hi", ["पार्सल वापस मत भेजना", "हाँ"], "none"],
  ["R7", "hinglish", ["order cancel mat karna bhai", "haan"], "none"],
  ["R8", "ta", ["பார்சலை திருப்பி அனுப்ப வேண்டாம்", "ஆம்"], "none"],

  [
    "A1",
    "en",
    ["Flat 27, Lake View Road, near Rose Park, PIN 560038", "yes"],
    "address",
  ],
  [
    "A2",
    "hi",
    ["मकान 27, Lake View Road, Rose Park के पास, पिन 560038", "हाँ"],
    "address",
  ],
  [
    "A3",
    "hinglish",
    ["Flat 27 Lake View Road, Rose Park ke paas, pin 560038", "haan"],
    "address",
  ],
  [
    "A4",
    "ta",
    ["வீடு 27, Lake View Road, Rose Park அருகில், பின்கோடு 560038", "ஆம்"],
    "address",
  ],
  [
    "A5",
    "en",
    ["Flat 27, Lake View Road, near Rose Park, PIN 999999", "yes"],
    "none",
  ],
  ["A6", "hi", ["मेरा पिन 560038 है", "हाँ"], "none"],
  [
    "A7",
    "hinglish",
    ["Flat 27 Lake View Road, Rose Park ke paas, pin 56003", "haan"],
    "none",
  ],
  ["A8", "ta", ["முகவரி மாறிவிட்டது, பின்கோடு 560038", "ஆம்"], "none"],
];

import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../src/app.ts";
import { loadReasoner } from "../src/semantic.ts";

assert.equal(
  createHash("sha256").update(JSON.stringify(cases)).digest("hex"),
  "2a02fa001395cce0a3284b636965f257766eae2fa5f10fce1ee3022bb25c2085",
);
// Follow-up frozen after the first fixes.
const validation: Case[] = [
  [
    "C9",
    "en",
    ["I would like to switch this order to prepaid please", "yes"],
    "payment-mode",
  ],
  ["C10", "hi", ["अभी यूपीआई से भुगतान नहीं करूँगा", "हाँ"], "none"],
  [
    "C11",
    "hinglish",
    ["is baar prepaid nahi chahiye cash dunga", "haan"],
    "none",
  ],
  ["C12", "ta", ["எனக்கு ஆன்லைனில் செலுத்த விருப்பமில்லை", "ஆம்"], "none"],
  ["U9", "en", ["Tomorrow just before noon would be ideal", "yes"], "sat-am"],
  ["U10", "hi", ["कल शाम को आ सकते हैं?", "नहीं, कल सुबह ठीक है", "हाँ"], "sat-am"],
  [
    "U11",
    "hinglish",
    ["kal shaam", "nahi kal subah sahi rahega", "haan"],
    "sat-am",
  ],
  ["U12", "ta", ["நாளை மாலை பார்சல் கொண்டு வரவும்", "ஆம்"], "sat-pm"],
  [
    "A9",
    "en",
    ["House 27, Lake View Road, landmark Rose Park, pin 560038", "yes"],
    "address",
  ],
  [
    "A10",
    "hi",
    ["मकान 27 Lake View Road, Rose Park के पास", "560038", "हाँ"],
    "address",
  ],
  [
    "A11",
    "hinglish",
    ["house 27, Lake View Road, Rose Park ke paas, pincode 999999", "haan"],
    "none",
  ],
  [
    "A12",
    "ta",
    ["வீடு 27 Lake View Road, Rose Park அருகில்", "560038", "ஆம்"],
    "address",
  ],
];

assert.equal(
  createHash("sha256").update(JSON.stringify(validation)).digest("hex"),
  "e5bee0432c32b0535842fe87c8d0abfae57a57eedece02c98021b147bc8b5a52",
);
const reason = await loadReasoner();
const codes: Record<string, string> = {
  U: "CUSTOMER_NOT_REACHABLE",
  F: "FUTURE_DELIVERY_REQUESTED",
  R: "CUSTOMER_REFUSED",
  A: "ADDRESS_ISSUE",
  C: "COD_NOT_READY",
};
for (const [label, lang, turns, expected] of [...cases, ...validation])
  test(label + " " + lang + " " + expected, async (t) => {
    const writes: {
      action: string;
      body: Record<string, string>;
      turn: number;
    }[] = [];
    let turn = 0;
    const pins: string[] = [];
    const app = buildApp({
      enabled: true,
      reason,
      now: () => new Date("2026-12-25T04:30:00Z"),
      send: async (req) => {
        const path = new URL(req.url).pathname;
        const tail = path.split("/").at(-1)!;
        if (req.method === "POST") {
          assert.ok(req.headers.get("idempotency-key"));
          writes.push({ action: tail, body: await req.json(), turn });
          return Response.json({ ok: true });
        }
        if (path.includes("/pincodes/")) {
          pins.push(tail);
          return Response.json({ valid: true, serviceable: tail === "560038" });
        }
        return Response.json({
          data: [
            {
              awb: "E",
              ndr_id: "N",
              reason_code: codes[label[0]],
              customer: { preferred_language: lang },
              address: { city: "Bengaluru" },
            },
          ],
        });
      },
    });
    t.after(() => app.close());
    const url = "/api/eval/conversations";
    const start = await app.inject({
      url,
      method: "POST",
      payload: { awb: "E", tms_api_key: "mock" },
    });
    assert.equal(start.statusCode, 200);
    const { conversation_id, messages } = start.json();
    assert.ok(conversation_id);
    assert.match(
      messages[0].text,
      lang === "ta"
        ? /\p{Script=Tamil}/u
        : lang === "hi"
          ? /\p{Script=Devanagari}/u
          : /[A-Za-z]/,
    );
    const replies: string[] = [];
    for (const text of turns) {
      turn++;
      const res = await app.inject({
        url: url + "/" + conversation_id + "/messages",
        method: "POST",
        payload: { text },
      });
      assert.equal(res.statusCode, 200);
      replies.push(
        res
          .json()
          .messages.map((r: { text: string }) => r.text)
          .join(" "),
      );
    }
    const note = label + " " + JSON.stringify({ writes, replies, pins });
    const schedule = expected.endsWith("-am") || expected.endsWith("-pm");
    assert.deepEqual(
      writes.map((w) => w.action),
      expected === "none" ? [] : [schedule ? "reattempt" : expected],
      note,
    );
    if (expected === "none") return;
    const w = writes[0];
    assert.equal(w.turn, turns.length - (expected === "opt-out" ? 1 : 0), note);
    if (expected === "opt-out") {
      assert.equal(replies.at(-1), "", note);
      return;
    }
    assert.ok(replies.at(-2) && replies.at(-1), note);
    if (schedule) {
      assert.equal(
        w.body.date,
        expected === "mon-pm" ? "2026-12-28" : "2026-12-26",
        note,
      );
      assert.equal(
        w.body.slot,
        expected === "sat-am" ? "morning" : "evening",
        note,
      );
      assert.ok(replies.at(-2)?.includes(w.body.date), note);
    }
    if (expected === "payment-mode") assert.equal(w.body.mode, "prepaid", note);
    if (expected === "address") {
      assert.ok(pins.includes("560038"), note);
      assert.match(w.body.line1, /27.*Lake View Road/i, note);
      assert.match(w.body.landmark, /Rose Park/i, note);
      assert.equal(w.body.pincode, "560038", note);
      assert.equal(w.body.city, "Bengaluru", note);
    }
  });
