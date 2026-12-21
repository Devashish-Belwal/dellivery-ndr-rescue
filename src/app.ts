import { predict, responses } from "./intent.ts";
import { parseAddress, addressCopy } from "./address.ts";
import {
  copy,
  language,
  confirmed,
  schedule,
  type Language,
} from "./language.ts";
import Fastify from "fastify";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Tms, type Transport } from "./tms.ts";

type Proposal = {
  action: Parameters<Tms["write"]>[1];
  body: Record<string, string>;
};
import type { Pool } from "pg";
import { Store } from "./store.ts";
export type Session = {
  id: string;
  version: number;
  tenant: string;
  contact: string;
  key: string;
  reason: string;
  brand: string;
  created: number;
  history: { at: number; role: string; text: string }[];
  pending?: Proposal & { id: string; response: string };
  owner?: boolean;
  reminded?: boolean;
  outcome?: string;
  resolved?: number;

  city: string;
  address?: { line1: string; landmark: string };
  locale: Language;

  awb: string;
  ndr: string;
  proposal?: Proposal;
  stopped?: boolean;
  done?: boolean;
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
const optOut =
  /^(stop[.!]?|stop bhejna band karo|unsubscribe)$|\b(?:stop (?:contacting|messaging|texting)|do not contact|don't message) me\b|मैसेज बंद करो|செய்தி அனுப்ப வேண்டாம்/i;
async function handle(s: Session, text: string, now: Date, tms: Tms) {
  s.locale = language(text, s.locale);
  const words = copy[s.locale];
  if (s.stopped) return reply("");
  if (optOut.test(text)) {
    s.stopped = true;
    s.proposal = undefined;
    s.pending = {
      action: "opt-out",
      body: {},
      id: randomUUID(),
      response: words.stop,
    };
    return reply(words.stop);
  }
  if (s.done || s.owner) return reply("");
  if (s.proposal && confirmed.test(text)) {
    const { action, body } = s.proposal;
    if (body.date < dateAt(now, 0)) {
      s.proposal = undefined;
      return reply(words.ask);
    }
    const response =
      action === "address"
        ? addressCopy[s.locale][2]
        : action === "reattempt"
          ? words.done
          : action === "rto"
            ? phrases[s.locale][2]
            : phrases[s.locale][3];
    s.pending = { action, body, id: randomUUID(), response };
    return reply(response);
  }
  s.proposal = undefined;
  const intent = predict(text);
  const answers = responses[s.locale];
  if (intent === "handoff") {
    s.owner = true;
    return reply(answers[0]);
  }
  if (intent === "abuse") {
    s.done = true;
    s.outcome = "closed";
    return reply(answers[1]);
  }
  if (
    intent === "incentive" ||
    /discount|refund|छूट|தள்ளுபடி|free delivery/i.test(text)
  )
    return reply(answers[2]);
  if (intent === "other") return reply(answers[3] + " " + words.ask);
  if (/\b(don't|do not|dont) (return|cancel|switch|pay)/i.test(text))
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
    if (pincode.length !== 6 || !(await tms.serves(pincode)))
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
import { readFile } from "node:fs/promises";
import type { Ndr } from "./tms.ts";
export function buildApp({
  enabled,
  send,
  db,
  workerKey,
  tickMs = 30000,
  now = () => new Date(),
  demoKey,
}: {
  enabled: boolean;
  send?: Transport;
  db?: Pool;
  workerKey?: string;
  tickMs?: number;
  now?: () => Date;
  demoKey?: string;
}) {
  const app = Fastify({ bodyLimit: 8192 });
  const store = new Store(db);
  app.get("/health", async () => ({ ok: true }));
  app.setErrorHandler((err, _req, res) => {
    res
      .code(err instanceof z.ZodError ? 400 : 502)
      .send({ error: "Request could not be completed" });
  });
  const base = "/api/eval/conversations";
  async function start(awb: string, key: string, provided?: Ndr) {
    const tms = new Tms(key, send);
    const event = provided ?? (await tms.lookup(awb));
    if (!event) return;
    const pref = event.customer.preferred_language;
    const locale =
      pref === "hi" || pref === "ta" || pref === "hinglish" ? pref : "en";
    const reason = event.reason_code;
    const opening =
      reason === "ADDRESS_ISSUE"
        ? addressCopy[locale][3]
        : reason === "COD_NOT_READY"
          ? phrases[locale][1] + " " + copy[locale].ask
          : reason === "CUSTOMER_REFUSED"
            ? phrases[locale][0] + " " + copy[locale].ask
            : copy[locale].ask;
    const tenant = store.fingerprint(key);
    const contact = store.fingerprint(
      tenant + ":" + (event.customer.phone || awb),
    );
    const stopped = await store.suppressed(contact);
    const created = now().getTime();
    const s = await store.start({
      id: randomUUID(),
      version: 0,
      tenant,
      contact,
      key,
      reason,
      brand: event.brand ?? "Pilot",
      created,
      locale,
      awb,
      ndr: event.ndr_id,
      city: event.address.city,
      stopped,
      history: stopped ? [] : [{ at: created, role: "agent", text: opening }],
    });
    return {
      conversation_id: s.id,
      ...reply(stopped || s.stopped ? "" : (s.history[0]?.text ?? "")),
    };
  }
  async function finish(s: Session, recovery: boolean) {
    const op = s.pending!;
    const tms = new Tms(s.key, send);
    if (!recovery) await store.save(s);
    const verified = recovery && (await tms.applied(s.awb, op.action, op.body));
    if (!verified) {
      if (op.action !== "opt-out" && (await store.suppressed(s.contact)))
        throw Error("Suppressed");
      await tms.write(s.awb, op.action, op.body, op.id);
    }
    s.pending = undefined;
    s.proposal = undefined;
    s.done = true;
    s.outcome = op.action;
    s.resolved = now().getTime();
    s.history.push(
      {
        at: s.resolved,
        role: "system",
        text: (verified ? "Reconciled " : "Recorded ") + op.action,
      },
      { at: s.resolved, role: "agent", text: op.response },
    );
    await store.save(s);
    return reply(op.response);
  }
  const queue = new Map<string, Promise<unknown>>();
  async function serial<T>(id: string, fn: () => Promise<T>) {
    const work = (queue.get(id) ?? Promise.resolve()).catch(() => {}).then(fn);
    queue.set(id, work);
    try {
      return await work;
    } finally {
      if (queue.get(id) === work) queue.delete(id);
    }
  }
  async function turn(id: string, text: string) {
    return serial(id, async () => {
      const s = await store.get(id);
      if (!s) return;
      if (s.pending && optOut.test(text) && s.pending.action !== "opt-out") {
        s.history.push({
          at: now().getTime(),
          role: "system",
          text: "Review uncertain " + s.pending.action + " after withdrawal",
        });
        s.pending = undefined;
        s.owner = true;
      }
      if (s.pending) return finish(s, true);
      if (s.stopped || (await store.suppressed(s.contact))) return reply("");
      s.history.push({ at: now().getTime(), role: "customer", text });
      const result = await handle(s, text, now(), new Tms(s.key, send));
      if (s.pending) return finish(s, false);
      for (const m of result.messages)
        s.history.push({ at: now().getTime(), role: "agent", text: m.text });
      await store.save(s);
      return result;
    });
  }
  if (db) {
    let running = false;
    const timer = setInterval(async () => {
      if (running) return;
      running = true;
      try {
        const { rows } = await db.query(
          "SELECT id FROM rescue.sessions WHERE ($1::text IS NULL OR tenant=$1) AND pending AND updated<now()-interval '60 seconds' ORDER BY updated LIMIT 5",
          [workerKey ? store.fingerprint(workerKey) : null],
        );
        for (const { id } of rows)
          await serial(id, async () => {
            const s = await store.get(id);
            if (s?.pending) await finish(s, true);
          }).catch(() => console.warn("Write pending reconciliation"));
        const due = await db.query(
          "SELECT id FROM rescue.sessions WHERE ($1::text IS NULL OR tenant=$1) AND due_at<=now() ORDER BY due_at LIMIT 100",
          [workerKey ? store.fingerprint(workerKey) : null],
        );
        for (const { id } of due.rows)
          await serial(id, async () => {
            const s = await store.get(id);
            if (
              !s ||
              s.done ||
              s.owner ||
              s.pending ||
              s.history.some((m) => m.role === "customer")
            )
              return;
            if (await store.suppressed(s.contact)) {
              s.stopped = true;
              await store.save(s);
              return;
            }
            const at = now().getTime();
            if (s.reminded) {
              if (at - s.created < 90 * 60000) return;
              s.owner = true;
              s.history.push({
                role: "system",
                at,
                text: "No response · assigned to desk",
              });
            } else {
              s.reminded = true;
              s.history.push({ role: "agent", at, text: copy[s.locale].ask });
            }
            await store.save(s);
          });
      } catch {
        console.warn("Recovery queue unavailable");
      } finally {
        running = false;
      }
    }, tickMs).unref();
    app.addHook("onClose", async () => {
      clearInterval(timer);
      while (running) await new Promise((resolve) => setTimeout(resolve, 50));
    });
  }
  if (demoKey && db) {
    const tenant = store.fingerprint(demoKey);
    const read = () => store.list(tenant);
    let refreshing = false;
    async function refresh() {
      if (refreshing) return;
      refreshing = true;
      try {
        const items = await read();
        const seen = new Set(items.map((s) => s.ndr));
        for await (const page of new Tms(demoKey!, send).pages()) {
          for (const event of page) {
            if (seen.size >= 50) break;
            if (!seen.has(event.ndr_id)) {
              await start(event.awb, demoKey!, event);
              seen.add(event.ndr_id);
            }
          }
          break;
        }
      } finally {
        refreshing = false;
      }
    }
    const sync = () =>
      refresh().catch(() => console.warn("Sandbox sync delayed"));
    void sync();
    const poll = setInterval(() => {
      void sync();
    }, 180000).unref();
    app.addHook("onClose", async () => {
      clearInterval(poll);
    });
    app.addHook("onRequest", async (req, res) => {
      if (
        req.headers.host !== app.listeningOrigin?.split("//")[1] &&
        req.headers.host !== "localhost:" + process.env.PORT &&
        req.headers.host !== "localhost:3000"
      )
        return res.code(403).send();
      if (
        req.headers.origin &&
        req.headers.origin !== "http://" + req.headers.host
      )
        return res.code(403).send();
      res
        .header("Cache-Control", "no-store")
        .header(
          "Content-Security-Policy",
          "default-src 'self'; frame-ancestors 'none'; base-uri 'none'",
        );
    });
    for (const [path, file, mime] of [
      ["/", "index.html", "text/html"],
      ["/desk.js", "desk.js", "text/javascript"],
      ["/desk.css", "desk.css", "text/css"],
    ]) {
      app.get(path, async (_, res) =>
        res.type(mime + "; charset=utf-8").send(await readFile("web/" + file)),
      );
    }
    app.get("/icon/:id", async (req, res) => {
      const { id } = z
        .object({ id: z.string().regex(/^[a-z0-9-]+$/) })
        .parse(req.params);
      return res
        .type("image/svg+xml")
        .send(
          await readFile("node_modules/lucide-static/icons/" + id + ".svg"),
        );
    });
    app.get("/desk", async () => ({
      refreshing,
      items: (await read()).map((s) => ({
        id: s.id,
        awb: s.awb,
        reason: s.reason,
        brand: s.brand,
        city: s.city,
        locale: s.locale,
        history: s.history,
        owner: s.owner,
        created: s.created,
        resolved: s.resolved,
        outcome: s.outcome,
        pending: s.pending?.action,
        proposal: s.proposal?.action,
        status: s.stopped
          ? "Opted out"
          : s.pending
            ? "Verifying"
            : s.done
              ? "Closed"
              : s.owner
                ? "Human"
                : "Active",
      })),
    }));
    app.post("/desk/action", async (req, res) => {
      const { id, action, text } = z
        .object({
          id: z.uuid(),
          action: z.enum(["take", "release", "message", "operator"]),
          text: z.string().trim().max(1000).optional(),
        })
        .parse(req.body);
      if ((await store.get(id))?.tenant !== tenant) return res.code(404).send();
      if (action === "message" && text) return turn(id, text);
      return serial(id, async () => {
        const s = await store.get(id);
        if (
          !s ||
          s.pending ||
          s.done ||
          s.stopped ||
          (await store.suppressed(s.contact))
        )
          return res.code(409).send();
        if (action === "operator") {
          if (
            !s.owner ||
            !text ||
            ![
              "I’m reviewing your shipment.",
              "Please confirm your preferred delivery day.",
              "I’ll check with the courier.",
            ].includes(text)
          )
            return res.code(400).send();
          s.history.push({ at: Date.now(), role: "operator", text });
        } else if (action === "take" || action === "release") {
          s.owner = action === "take";
          s.proposal = undefined;
          s.history.push({
            at: Date.now(),
            role: "system",
            text: s.owner ? "Desk took over" : "Automation resumed",
          });
        } else return res.code(400).send();
        await store.save(s);
        return { ok: true };
      });
    });
  }
  if (enabled) {
    app.post(base, async (req, res) => {
      const { awb, tms_api_key } = z
        .object({
          awb: z.string().regex(/^[\w-]{1,100}$/),
          tms_api_key: z.string().regex(/^[!-~]{1,512}$/),
        })
        .parse(req.body);
      return (
        (await start(awb, tms_api_key)) ??
        res.code(404).send({ error: "No open NDR" })
      );
    });
    app.post<{ Params: { id: string } }>(
      base + "/:id/messages",
      async (req, res) => {
        const { text } = z
          .object({ text: z.string().trim().min(1).max(2000) })
          .parse(req.body);
        return (
          (await turn(z.uuid().parse(req.params.id), text)) ??
          res.code(404).send({ error: "Unknown conversation" })
        );
      },
    );
  }
  return app;
}
