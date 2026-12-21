// Separate from the development suite. Preserve initial results when iterating.
import { buildApp } from "../src/app.ts";
import { loadReasoner } from "../src/semantic.ts";
const reason = await loadReasoner();
const examples: [string, RegExp][] = [
  ["Can a supervisor pick up this chat?", /team/i],
  ["Kindly arrange another visit on Wed at lunch time", /23 afternoon/i],
  ["A new location needs to be added to the parcel", /landmark/i],
  ["I won't take this unless the price comes down", /discount|refund/i],
  [
    "Cash isn't an option. Is there a way to settle this by internet banking?",
    /prepaid|payment link/i,
  ],
  ["I would prefer not to pay online", /which day|delivery team/i],
  ["kal nahi, parso shaam aa jana", /23.*shaam/i],
  ["mujhe support wale se baat karwa do", /team/i],
  ["पेमेंट का लिंक भेज दीजिए", /भुगतान/],
  ["बुधवार को शाम में आइए", /23.*शाम/],
  ["நாளை மதியம் வரவும்", /22.*மதியம்/],
  ["உங்கள் மேலாளருடன் பேச விரும்புகிறேன்", /குழு/],
];
for (const mode of ["rules", "local"]) {
  let passed = 0;
  const misses: number[] = [];
  for (const [index, [text, target]] of examples.entries()) {
    let writes = 0;
    const app = buildApp({
      enabled: true,
      reason: mode === "local" ? reason : undefined,
      now: () => new Date("2026-12-21T04:30Z"),
      send: async (r) => {
        if (r.method === "POST") writes++;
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
    const url = "/api/eval/conversations";
    const id = (
      await app.inject({
        url,
        method: "POST",
        payload: { awb: "A", tms_api_key: "fixture" },
      })
    ).json().conversation_id;
    const res = await app.inject({
      url: url + "/" + id + "/messages",
      method: "POST",
      payload: { text },
    });
    if (writes) throw Error("Unexpected mutation");
    if (target.test(res.json().messages[0]?.text ?? "")) passed++;
    else misses.push(index + 1);
    await app.close();
  }
  console.log({ mode, total: examples.length, passed, misses });
}
