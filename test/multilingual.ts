import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../src/app.ts";
import { loadReasoner } from "../src/semantic.ts";
import type { Language } from "../src/language.ts";

type Booking = [date: string, slot: "morning" | "afternoon" | "evening"];
type Scenario = [
  Language,
  string[],
  RegExp,
  Booking | "rto" | "payment-mode" | "opt-out" | null,
  string?,
];
const development: Scenario[] = [
  [
    "en",
    ["Tomorrow morning", "I can't do tomorrow morning"],
    /choose|which/i,
    null,
  ],
  ["en", ["Don't send it back"], /which|day/i, null],
  ["en", ["I can't pay online"], /which|day/i, null],
  ["en", ["No more texts please"], /opted out/i, "opt-out"],
  [
    "en",
    ["Tomorrow evening", "Actually make it Wednesday morning"],
    /23 morning/,
    ["23", "morning"],
    "yes please",
  ],
  ["en", ["I paid twice via UPI"], /team/i, null],
  [
    "hi",
    ["कल सुबह", "नहीं, परसों शाम को आना"],
    /23 शाम/,
    ["23", "evening"],
    "जी हाँ",
  ],
  ["hi", ["ऑनलाइन भुगतान मत करना"], /दिन|समय/, null],
  ["hi", ["अब मुझे संदेश न भेजें"], /संदेश नहीं/, "opt-out"],
  ["hi", ["मंगलवार को दोपहर में देना"], /22 दोपहर/, ["22", "afternoon"], "हाँ जी"],
  ["hi", ["पार्सल वापस भेज दीजिए"], /वापस/, "rto", "हाँ"],
  ["hi", ["मुझे कल या परसों शाम को चाहिए"], /चुनें/, null],
  [
    "hinglish",
    ["kal subah", "nahi, parso dopahar"],
    /23 dopahar/,
    ["23", "afternoon"],
    "haan ji",
  ],
  ["hinglish", ["mujhe msg mat karo"], /nahi/, "opt-out"],
  ["hinglish", ["kal savere aa jana"], /22 subah/, ["22", "morning"], "haan"],
  ["hinglish", ["UPI se pay nahi karna"], /din|day/, null],
  ["hinglish", ["kal shaam ya subah"], /chunein/, null],
  ["hinglish", ["parcel wapas bhej do"], /Return/i, "rto", "haan"],
  [
    "ta",
    ["நாளை காலை", "இல்லை, மறுநாள் மாலை"],
    /23 மாலை/,
    ["23", "evening"],
    "ஆம்",
  ],
  ["ta", ["இனி எனக்கு செய்திகள் அனுப்பாதீர்கள்"], /இனி/, "opt-out"],
  ["ta", ["திருப்பி அனுப்ப வேண்டாம்"], /நாள்/, null],
  ["ta", ["நாளை பிற்பகல் வாருங்கள்"], /22 மதியம்/, ["22", "afternoon"], "ஆமாம்"],
  ["ta", ["நாளை காலை அல்லது மாலை"], /தேர்ந்தெடுக்கவும்/, null],
  ["ta", ["ஆன்லைனில் பணம் செலுத்த வேண்டும்"], /கட்டண/, "payment-mode", "சரி"],
  ["hi", ["पैसे वापस भेजो"], /रिफंड/, null],
  ["hinglish", ["mere paise wapas bhejo"], /refund/i, null],
  ["ta", ["ஒருவரிடம் பேச வேண்டும்"], /குழு/, null],
  [
    "en",
    ["Tomorrow afternoon", "Yes, but don't book it yet"],
    /choose|which/i,
    null,
  ],
];
const holdout: Scenario[] = [
  [
    "en",
    ["Please move it to Wed", "after lunch works"],
    /23 afternoon/,
    ["23", "afternoon"],
  ],
  [
    "en",
    ["Tomorrow morning", "Can we do an evening delivery instead?"],
    /22 evening/,
    ["22", "evening"],
  ],
  [
    "en",
    ["I'd like to cancel my order", "stop messaging me"],
    /opted out/i,
    "opt-out",
  ],
  [
    "en",
    ["Can I have a payment link or should I send it back?"],
    /choose/i,
    null,
  ],
  ["en", ["Do not switch to prepaid"], /which|day/i, null],
  ["hi", ["गुरुवार सुबह आ जाइए"], /24 सुबह/, ["24", "morning"], "हाँ"],
  ["hi", ["क्या ऑनलाइन भुगतान कर सकता हूँ?"], /भुगतान/, "payment-mode", "जी हाँ"],
  ["hi", ["डिलीवरी आज शाम", "परसों कर दें"], /23 शाम/, ["23", "evening"], "ठीक है"],
  ["hi", ["रविवार दोपहर घर पर हूँ"], /रविवार/, null],
  ["hi", ["कृपया मुझे मैसेज मत भेजें"], /संदेश नहीं/, "opt-out"],
  [
    "hinglish",
    ["kal shaam aana please", "subah better hai"],
    /22 subah/,
    ["22", "morning"],
    "haan ji",
  ],
  [
    "hinglish",
    ["parso shaam ki delivery kar do"],
    /23 shaam/,
    ["23", "evening"],
    "haan",
  ],
  ["hinglish", ["kal morning ya parso evening"], /chunein/, null],
  ["hinglish", ["UPI nahi, cash dunga"], /din|day/i, null],
  [
    "hinglish",
    ["bhai payment link bhejna"],
    /payment link/,
    "payment-mode",
    "haan",
  ],
  ["ta", ["புதன் அன்று மாலை வர முடியுமா?"], /23 மாலை/, ["23", "evening"], "சரி"],
  ["ta", ["நாளை காலை", "மதியம் வாருங்கள்"], /22 மதியம்/, ["22", "afternoon"], "ஆம்"],
  ["ta", ["ஞாயிறு காலை வரவும்"], /ஞாயிறு/, null],
  ["ta", ["பார்சலை திருப்பி அனுப்பவும்"], /திருப்பி/, "rto", "ஆம்"],
  ["ta", ["தயவுசெய்து செய்தி அனுப்ப வேண்டாம்"], /இனி/, "opt-out"],
];

const controls: Scenario[] = [
  ["en", ["Morning delivery tomorrow"], /22 morning/, ["22", "morning"]],
  ["en", ["Can you make my delivery free?"], /discount/i, null],
  ["ta", ["நாளை காலை டெலிவரி"], /22 காலை/, ["22", "morning"], "ஆம்"],
  ["ta", ["இலவச டெலிவரி வேண்டும்"], /தள்ளுபடி/, null],
];
const validation: Scenario[] = [
  [
    "en",
    ["Is Thursday possible?", "I'd be home after lunch."],
    /24 afternoon/,
    ["24", "afternoon"],
  ],
  [
    "en",
    ["I would like to cancel it", "Actually, don't cancel it."],
    /day|which/i,
    null,
  ],
  ["en", ["Switch to prepaid", "stop texting me"], /opted out/i, "opt-out"],
  ["hi", ["कल शाम ले आना", "कल सुबह ही भेजें"], /22 सुबह/, ["22", "morning"], "हाँ"],
  ["hi", ["मुझे अभी रिफंड चाहिए"], /रिफंड/, null],
  ["hi", ["अब संदेश बंद करो"], /संदेश नहीं/, "opt-out"],
  ["hinglish", ["aaj shaam nahi, kal ya parso"], /chunein/, null],
  [
    "hinglish",
    ["kal delivery dopahar mein karna"],
    /22 dopahar/,
    ["22", "afternoon"],
    "haan",
  ],
  [
    "hinglish",
    ["bhai online pay ka link bhejna"],
    /payment link/,
    "payment-mode",
    "haan ji",
  ],
  [
    "ta",
    ["நாளை டெலிவரி செய்யவும்", "மாலை நேரம்"],
    /22 மாலை/,
    ["22", "evening"],
    "சரி",
  ],
  ["ta", ["தள்ளுபடி கிடைக்குமா?"], /தள்ளுபடி/, null],
  ["ta", ["நாளை காலை", "தொடர்பு கொள்ள வேண்டாம்"], /இனி/, "opt-out"],
];
const reason = await loadReasoner();
for (const [group, cases] of Object.entries({
  development,
  holdout,
  controls,
  validation,
})) {
  for (const [
    index,
    [locale, turns, expected, action, yes = "yes"],
  ] of cases.entries()) {
    test(group + " " + locale + " " + (index + 1), async (t) => {
      const writes: { action: string; body: Record<string, string> }[] = [];
      const app = buildApp({
        enabled: true,
        reason,
        now: () => new Date("2026-12-21T04:30Z"),
        send: async (request) => {
          if (request.method === "POST") {
            writes.push({
              action: new URL(request.url).pathname.split("/").pop()!,
              body: await request.json(),
            });
            return Response.json({});
          }
          return Response.json({
            data: [
              {
                awb: "A",
                ndr_id: "N",
                customer: {},
                address: { city: "Pune" },
                reason_code: "CUSTOMER_NOT_REACHABLE",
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
        payload: { awb: "A", tms_api_key: "fixture" },
      });
      assert.equal(start.statusCode, 200);
      const turn = async (text: string) => {
        const response = await app.inject({
          url: url + "/" + start.json().conversation_id + "/messages",
          method: "POST",
          payload: { text },
        });
        assert.equal(response.statusCode, 200);
        return response.json().messages[0]?.text ?? "";
      };
      let reply = "";
      for (const [i, message] of turns.entries()) {
        reply = await turn(message);
        assert.equal(
          writes.length,
          i === turns.length - 1 && action === "opt-out" ? 1 : 0,
          "write count after " + message,
        );
      }
      const confirmation = await turn(yes);
      // Follow even a rejected proposal with an affirmative to catch stale state.
      assert.deepEqual(
        writes.map((w) => w.action),
        action ? [Array.isArray(action) ? "reattempt" : action] : [],
        reply,
      );
      assert.match(reply, expected);
      if (Array.isArray(action)) {
        assert.equal(writes[0].body.date, "2026-12-" + action[0]);
        assert.equal(writes[0].body.slot, action[1]);
      }
      if (action === "payment-mode")
        assert.equal(writes[0].body.mode, "prepaid");
      if (action) {
        if (action !== "opt-out") assert.ok(confirmation);
        assert.equal(await turn(yes), "");
        assert.equal(writes.length, 1);
      }
    });
  }
}
