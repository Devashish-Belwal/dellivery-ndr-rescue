import { parseAddress, addressCopy } from "./address.ts";
import {
  copy,
  language,
  confirmed,
  schedule,
  type Language,
} from "./language.ts";
import Fastify from "fastify";
import { randomUUID, createHash } from "node:crypto";
import { z } from "zod";
import { Tms, type Transport } from "./tms.ts";

type Proposal = {
  action: Parameters<Tms["write"]>[1];
  body: Record<string, string>;
};
type Session = {
  city: string;
  address?: { line1: string; landmark: string };
  locale: Language;
  tms: Tms;
  awb: string;
  ndr: string;
  proposal?: Proposal;
  stopped?: boolean;
  done?: boolean;
  tail: Promise<void>;
  expires: number;
};
const reply = (text: string) => ({ messages: text ? [{ text }] : [] });
function dateAt(now: Date, days: number) {
  const local = new Date(now.getTime() + 330 * 60000);
  local.setUTCDate(local.getUTCDate() + days);
  return local.toISOString().slice(0, 10);
}
const phrases = {
  en: [
    "Confirm return?",
    "Switch to prepaid and request a payment link?",
    "Return confirmed.",
    "Prepaid selected. The carrier sends the payment link.",
  ],
  hi: [
    "वापस भेजना है?",
    "ऑनलाइन भुगतान का लिंक मँगवाएँ?",
    "वापसी तय हो गई है।",
    "ऑनलाइन भुगतान चुना गया। भुगतान लिंक कूरियर भेजेगा।",
  ],
  hinglish: [
    "Return confirm kar doon?",
    "Prepaid karke payment link mangwa doon?",
    "Return confirm ho gaya.",
    "Prepaid select ho gaya. Courier link bhejega.",
  ],
  ta: [
    "திருப்பி அனுப்பலாமா?",
    "ஆன்லைன் கட்டண இணைப்பைக் கோரலாமா?",
    "திருப்பி அனுப்ப உறுதி செய்யப்பட்டது.",
    "ஆன்லைன் கட்டணம் தேர்ந்தெடுக்கப்பட்டது. கூரியர் இணைப்பை அனுப்பும்.",
  ],
};
async function handle(s: Session, text: string, now: Date) {
  s.locale = language(text, s.locale);
  const words = copy[s.locale];
  if (s.stopped) return reply("");
  if (
    /^(stop[.!]?|stop bhejna band karo|unsubscribe|stop messaging me)$/i.test(
      text,
    )
  ) {
    s.stopped = true;
    s.proposal = undefined;
    await s.tms.write(
      s.awb,
      "opt-out",
      {},
      createHash("sha256")
        .update(s.ndr + ":opt-out")
        .digest("hex"),
    );
    return reply(words.stop);
  }
  if (s.done) return reply("");
  if (s.proposal && confirmed.test(text)) {
    const { action, body } = s.proposal;
    if (body.date < dateAt(now, 0)) {
      s.proposal = undefined;
      return reply(words.ask);
    }
    const key = createHash("sha256")
      .update(JSON.stringify([s.ndr, action, body]))
      .digest("hex");
    await s.tms.write(s.awb, action, body, key);
    s.done = true;
    return reply(
      action === "address"
        ? addressCopy[s.locale][2]
        : action === "reattempt"
          ? words.done
          : action === "rto"
            ? phrases[s.locale][2]
            : phrases[s.locale][3],
    );
  }
  s.proposal = undefined;
  if (/discount|refund|छूट|தள்ளுபடி|free delivery/i.test(text))
    return reply(words.ask);
  if (
    /never ordered|cancel it|return it|order hi nahi|wapas le|वापस ले|रद्द|திருப்பி அனுப்ப|ரத்து/i.test(
      text,
    )
  ) {
    s.proposal = {
      action: "rto",
      body: { reason: "Customer confirmed return" },
    };
    return reply(phrases[s.locale][0]);
  }
  if (/upi|pay online|online pay|ऑनलाइन भुगतान|ஆன்லைனில்/i.test(text)) {
    s.proposal = { action: "payment-mode", body: { mode: "prepaid" } };
    return reply(phrases[s.locale][1]);
  }
  const parts = parseAddress(text);
  if (parts) s.address = parts;
  const pincode = text.match(/\b\d{5,6}\b/)?.[0];
  if (s.address && pincode) {
    const [retry, confirm] = addressCopy[s.locale];
    if (pincode.length !== 6 || !(await s.tms.serves(pincode)))
      return reply(retry);
    s.proposal = {
      action: "address",
      body: { ...s.address, city: s.city, pincode },
    };
    return reply(
      [confirm, s.address.line1, s.address.landmark, s.city, pincode].join(
        " · ",
      ),
    );
  }
  const request = schedule(text);
  if (!request) return reply(words.ask);
  const { days, slot } = request;
  const date = dateAt(now, days);
  if (new Date(date).getUTCDay() === 0) return reply(words.ask);
  s.proposal = {
    action: "reattempt",
    body: { date, slot, note: "Customer confirmed" },
  };
  return reply(words.confirm + " " + date + " " + words.slots[slot] + "?");
}
export function buildApp({
  enabled,
  send,
  now = () => new Date(),
}: {
  enabled: boolean;
  send?: Transport;
  now?: () => Date;
}) {
  const app = Fastify({ bodyLimit: 8192 });
  app.get("/health", async () => ({ ok: true }));
  if (!enabled) return app;
  const sessions = new Map<string, Session>();
  const base = "/api/eval/conversations";
  app.setErrorHandler((err, _req, res) => {
    res
      .code(err instanceof z.ZodError ? 400 : 502)
      .send({ error: "Request could not be completed" });
  });
  app.post(base, async (req, res) => {
    const { awb, tms_api_key } = z
      .object({
        awb: z.string().regex(/^[\w-]{1,100}$/),
        tms_api_key: z.string().regex(/^[!-~]{1,512}$/),
      })
      .parse(req.body);
    const tms = new Tms(tms_api_key, send);
    const event = await tms.lookup(awb);
    if (!event) return res.code(404).send({ error: "No open NDR" });
    const conversation_id = randomUUID();
    const pref = event.customer.preferred_language;
    const locale =
      pref === "hi" || pref === "ta" || pref === "hinglish" ? pref : "en";
    sessions.set(conversation_id, {
      city: event.address.city,
      locale,
      tms,
      awb,
      ndr: event.ndr_id,
      tail: Promise.resolve(),
      expires: Date.now() + 3600000,
    });
    return {
      conversation_id,
      ...reply(
        event.reason_code === "ADDRESS_ISSUE"
          ? addressCopy[locale][3]
          : event.reason_code === "COD_NOT_READY"
            ? phrases[locale][1] + " " + copy[locale].ask
            : event.reason_code === "CUSTOMER_REFUSED"
              ? phrases[locale][0] + " " + copy[locale].ask
              : copy[locale].ask,
      ),
    };
  });
  const cleanup = setInterval(() => {
    for (const [id, s] of sessions)
      if (s.expires < Date.now()) sessions.delete(id);
  }, 60000).unref();
  app.addHook("onClose", async () => {
    clearInterval(cleanup);
  });
  app.post<{ Params: { id: string } }>(
    base + "/:id/messages",
    async (req, res) => {
      const { text } = z
        .object({ text: z.string().trim().min(1).max(2000) })
        .parse(req.body);
      const s = sessions.get(req.params.id);
      if (!s || s.expires < Date.now())
        return res.code(404).send({ error: "Unknown conversation" });
      const result = s.tail.then(() => handle(s, text, now()));
      s.tail = result.then(
        () => {},
        () => {},
      );
      return result;
    },
  );
  return app;
}
