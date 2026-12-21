import test from "node:test";
import assert from "node:assert/strict";
import { buildApp } from "../src/app.ts";

async function scenario(
  reason = "CUSTOMER_NOT_REACHABLE",
  language = "en",
  clock = "2026-12-21T05:00Z",
) {
  const writes: { url: string; body: unknown }[] = [];
  const app = buildApp({
    enabled: true,
    now: () => new Date(clock),
    send: async (req) => {
      assert.equal(req.headers.get("authorization"), "Bearer fixture");
      if (req.method === "POST") {
        writes.push({ url: new URL(req.url).pathname, body: await req.json() });
        return Response.json({ ok: true });
      }
      if (req.url.includes("/pincodes/"))
        return Response.json({
          valid: true,
          serviceable: req.url.endsWith("560038"),
        });
      return Response.json({
        data: [
          {
            awb: "A1",
            ndr_id: "N1",
            reason_code: reason,
            customer: { preferred_language: language },
            address: { city: "Bengaluru" },
          },
        ],
      });
    },
  });
  const url = "/api/eval/conversations";
  const start = await app.inject({
    method: "POST",
    url,
    payload: { awb: "A1", tms_api_key: "fixture" },
  });
  assert.equal(start.statusCode, 200);
  const turn = async (text: string) => {
    const result = await app.inject({
      method: "POST",
      url: url + "/" + start.json().conversation_id + "/messages",
      payload: { text },
    });
    assert.equal(result.statusCode, 200);
    return result
      .json()
      .messages.map((m: { text: string }) => m.text)
      .join(" ");
  };
  return { turn, writes, opening: start.json().messages[0].text, app };
}

test("customer confirms an IST slot once even with overlapping confirmations", async () => {
  const { turn, writes, opening } = await scenario();
  assert.match(opening, /delivery/i);
  assert.match(await turn("Tomorrow morning please"), /2026-12-22/);
  assert.equal(writes.length, 0);
  await Promise.all([turn("Yes, correct"), turn("Yes, correct")]);
  assert.deepEqual(writes, [
    {
      url: "/v1/shipments/A1/reattempt",
      body: { date: "2026-12-22", slot: "morning", note: "Customer confirmed" },
    },
  ]);
});
test("a Tamil correction replaces the old proposal before confirmation", async () => {
  const { turn, writes } = await scenario("FUTURE_DELIVERY_REQUESTED", "ta");
  assert.match(await turn("நாளை காலை"), /காலை/);
  assert.match(await turn("நாளை மறுநாள் மாலை"), /2026-12-23/);
  await turn("ஆம், சரி");
  assert.deepEqual(writes[0]?.body, {
    date: "2026-12-23",
    slot: "evening",
    note: "Customer confirmed",
  });
});
test("STOP cancels an outstanding proposal and silences later turns", async () => {
  const { turn, writes } = await scenario();
  await turn("kal subah");
  await turn("stop bhejna band karo");
  assert.equal(await turn("haan"), "");
  assert.deepEqual(writes, [{ url: "/v1/shipments/A1/opt-out", body: {} }]);
});
test("Sunday is rejected without silently shifting the request", async () => {
  const { turn, writes } = await scenario();
  await turn("2026-12-27 morning");
  await turn("yes");
  assert.equal(writes.length, 0);
  const sat = await scenario(
    "FUTURE_DELIVERY_REQUESTED",
    "en",
    "2026-12-26T10:00Z",
  );
  await sat.turn("tomorrow morning");
  await sat.turn("yes");
  assert.equal(sat.writes.length, 0);
});
test("a payment switch and a return each require explicit confirmation", async () => {
  for (const [reason, input, path] of [
    ["COD_NOT_READY", "UPI link bhej do", "payment-mode"],
    ["CUSTOMER_REFUSED", "I never ordered this. Cancel it.", "rto"],
  ]) {
    const { turn, writes } = await scenario(reason);
    await turn(input);
    assert.equal(writes.length, 0);
    await turn("yes");
    assert.equal(writes[0]?.url, "/v1/shipments/A1/" + path);
  }
});
test("address keeps the house and landmark across invalid and unserved PIN corrections", async () => {
  const { turn, writes } = await scenario("ADDRESS_ISSUE");
  await turn(
    "The address is wrong. It is Flat 302, Shanti Apartments, Sector 21, near SBI ATM, pincode 56003",
  );
  await turn("yes");
  await turn("Sorry, 560039");
  await turn("yes");
  assert.equal(writes.length, 0);
  assert.match(await turn("Sorry, 560038"), /560038/);
  await turn("yes");
  assert.deepEqual(writes, [
    {
      url: "/v1/shipments/A1/address",
      body: {
        line1: "Flat 302, Shanti Apartments, Sector 21",
        landmark: "SBI ATM",
        city: "Bengaluru",
        pincode: "560038",
      },
    },
  ]);
});
test("a paraphrased human request pauses automation", async () => {
  const { turn, writes } = await scenario();
  assert.match(await turn("Could I speak with a real person please?"), /team/i);
  assert.equal(await turn("tomorrow afternoon"), "");
  assert.equal(writes.length, 0);
});
test("explicit contact withdrawal overrides scheduling words", async () => {
  const { turn, writes } = await scenario();
  await turn("Please stop contacting me about tomorrow morning");
  assert.deepEqual(writes, [{ url: "/v1/shipments/A1/opt-out", body: {} }]);
  assert.equal(await turn("yes"), "");
});
