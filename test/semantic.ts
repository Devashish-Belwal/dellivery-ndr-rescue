import test from "node:test";
import assert from "node:assert/strict";
import { buildApp } from "../src/app.ts";
import { loadReasoner } from "../src/semantic.ts";
const reason = await loadReasoner();
test("indirect request for a person transfers the conversation without booking", async (t) => {
  const app = buildApp({
    enabled: true,
    reason,
    send: async () =>
      Response.json({
        data: [
          {
            awb: "A",
            ndr_id: "N",
            reason_code: "CUSTOMER_NOT_REACHABLE",
            customer: {},
            address: { city: "Delhi" },
          },
        ],
      }),
  });
  t.after(() => app.close());
  const url = "/api/eval/conversations";
  const id = (
    await app.inject({
      url,
      method: "POST",
      payload: { awb: "A", tms_api_key: "k" },
    })
  ).json().conversation_id;
  const turn = async (text: string) =>
    (
      await app.inject({
        url: url + "/" + id + "/messages",
        method: "POST",
        payload: { text },
      })
    ).json().messages;
  assert.match(
    (await turn("Could you put me through to one of your colleagues?"))[0].text,
    /team/,
  );
  assert.deepEqual(await turn("tomorrow morning"), []);
});
