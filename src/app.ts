import { registerChat } from "./chat.ts";
import { predict, responses } from "./intent.ts";
import { parseAddress, addressCopy } from "./address.ts";
import {
  copy,
  language,
  confirmed,
  schedule,
  normalize,
  dateAt,
  askTime,
  type Draft,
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
  attemptedAt?: string;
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
  draft?: Draft;

  awb: string;
  ndr: string;
  proposal?: Proposal;
  stopped?: boolean;
  done?: boolean;
};
const reply = (text: string) => ({ messages: text ? [{ text }] : [] });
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
function initialQuestion(reason: string, locale: Language) {
  const opening =
    reason === "ADDRESS_ISSUE"
      ? addressCopy[locale][3]
      : reason === "COD_NOT_READY"
        ? phrases[locale][1] + " " + copy[locale].ask
        : reason === "CUSTOMER_REFUSED"
          ? phrases[locale][0] + " " + copy[locale].ask
          : copy[locale].ask;
  return opening;
}
const optOut =
  /^(stop[.!]?|stop bhejna band karo|unsubscribe)$|\b(?:stop (?:contacting|messaging|texting)|do not contact|don't message) me\b|मैसेज बंद करो|செய்தி அனுப்ப வேண்டாம்/i;
async function handle(s: Session, text: string, now: Date, tms: Tms) {
  text = normalize(text);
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
  const draft = s.draft;
  s.draft = undefined;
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
  if (
    /\b(don't|do not|dont|never) (return|cancel|switch|pay)|(?:cancel|return) (?:mat|nahi)|रद्द मत|ரத்து வேண்டாம்/i.test(
      text,
    )
  )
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
  if (
    /\b(?:upi|prepaid|online|return|cancel)\b.*\b(?:nahi|mat|no thanks)\b|(?:ऑनलाइन|रद्द).*नहीं|(?:ஆன்லைன்|ரத்து).*வேண்டாம்|\b(?:no|not) (?:upi|prepaid|online)\b/i.test(
      text,
    )
  )
    return reply(words.ask);
  if (/upi|pay online|online pay|ऑनलाइन भुगतान|ஆன்லைனில்/i.test(text)) {
    s.proposal = { action: "payment-mode", body: { mode: "prepaid" } };
    return reply(phrases[s.locale][1]);
  }
  const parts = parseAddress(text);
  if (parts) s.address = parts;
  const pincode = text.match(/\b\d{5,6}\b/)?.[0];
  if (parts && !pincode) return reply(addressCopy[s.locale][0]);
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
  const request = schedule(text, now, draft);
  s.draft = request.draft;
  const { date, slot } = request.draft;
  if (!date || !slot)
    return reply(askTime[s.locale][request.prompt] ?? words.ask);
  s.proposal = {
    action: "reattempt",
    body: { date, slot, note: "Customer confirmed" },
  };
  return reply(words.confirm + " " + date + " " + words.slots[slot] + "?");
}
import { readFile } from "node:fs/promises";
import type { Ndr } from "./tms.ts";
export const policySchema = z.record(
  z.string(),
  z
    .object({
      actions: z.array(z.enum(["address", "rto", "payment-mode", "reattempt"])),
      languages: z.array(z.enum(["en", "hi", "ta", "hinglish"])).min(1),
      greeting: z.string().max(60).optional(),
    })
    .strict(),
);
export function buildApp({
  policies = {},
  enabled,
  customer,
  send,
  db,
  workerKey,
  tickMs = 30000,
  now = () => new Date(),
  demoKey,
}: {
  policies?: z.infer<typeof policySchema>;
  enabled: boolean;
  customer?: import("fastify").FastifyInstance;
  send?: Transport;
  db?: Pool;
  workerKey?: string;
  tickMs?: number;
  now?: () => Date;
  demoKey?: string;
}) {
  const app = Fastify({ bodyLimit: 8192 });
  const store = new Store(db);
  const policy = (brand: string) =>
    Object.hasOwn(policies, brand) ? policies[brand] : undefined;
  app.get("/health", async () => ({ ok: true }));
  app.setErrorHandler((err, _req, res) => {
    res
      .code(err instanceof z.ZodError ? 400 : 502)
      .send({ error: "Request could not be completed" });
  });
  const base = "/api/eval/conversations";
  function initial(event: Ndr, key: string, closed = false): Session {
    const awb = event.awb;
    const pref = event.customer.preferred_language;
    let locale: Language =
      pref === "hi" || pref === "ta" || pref === "hinglish" ? pref : "en";
    const reason = event.reason_code;
    const config = policy(event.brand ?? "Pilot");
    if (config && !config.languages.includes(locale))
      locale = config.languages[0];
    const restricted =
      config &&
      ((reason === "COD_NOT_READY" &&
        !config.actions.includes("payment-mode")) ||
        (reason === "CUSTOMER_REFUSED" && !config.actions.includes("rto")));
    const opening =
      (config?.greeting ? config.greeting + " · " : "") +
      (restricted ? copy[locale].ask : initialQuestion(reason, locale));
    const tenant = store.fingerprint(key);
    const contact = store.fingerprint(
      tenant + ":" + (event.customer.phone || awb),
    );
    const stopped = false;
    const created = now().getTime();
    return {
      done: closed,
      outcome: closed ? "archived" : undefined,
      attemptedAt: event.attempted_at,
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
      history: closed ? [] : [{ at: created, role: "agent", text: opening }],
    };
  }
  async function start(awb: string, key: string) {
    const event = await new Tms(key, send).lookup(awb);
    if (!event) return;
    const state = initial(event, key);
    const stopped = await store.suppressed(state.contact);
    if (stopped) {
      state.stopped = true;
      state.history = [];
    }
    const s = await store.start(state);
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
      const config = policy(s.brand);
      if (
        config &&
        s.proposal &&
        !config.actions.includes(
          s.proposal.action as (typeof config.actions)[number],
        )
      )
        s.proposal = undefined;
      let result = await handle(s, text, now(), new Tms(s.key, send));
      if (
        config &&
        !s.done &&
        !s.pending &&
        !s.stopped &&
        !s.owner &&
        (!config.languages.includes(s.locale) ||
          (s.proposal &&
            !config.actions.includes(
              s.proposal.action as (typeof config.actions)[number],
            )))
      ) {
        s.owner = true;
        s.proposal = undefined;
        result = reply(responses[s.locale][0]);
      }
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
        for (let start = 0; start < due.rows.length; start += 5)
          await Promise.all(
            due.rows.slice(start, start + 5).map(({ id }) =>
              serial(id, async () => {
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
                  s.history.push({
                    role: "agent",
                    at,
                    text: copy[s.locale].ask,
                  });
                }
                await store.save(s);
              }),
            ),
          );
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
  if (demoKey) {
    const tenant = store.fingerprint(demoKey);
    const read = () => store.list(tenant);
    let refreshing = false,
      shuttingDown = false,
      syncError = false,
      lastSync = 0;
    async function refresh() {
      if (refreshing) return;
      refreshing = true;
      try {
        const prior = new Map((await read()).map((s) => [s.ndr, s]));
        const seen = new Set(prior.keys());
        const client = new Tms(demoKey!, send);
        for (const status of ["closed", "open"] as const) {
          for await (const page of client.pages(status)) {
            if (shuttingDown) return;
            for (const e of page) {
              const old = prior.get(e.ndr_id);
              if (!old) continue;
              const archive = status === "closed" && !old.done && !old.pending;
              if (archive || (!old.attemptedAt && e.attempted_at)) {
                await serial(old.id, async () => {
                  const current = await store.get(old.id);
                  if (!current) return;
                  current.attemptedAt ??= e.attempted_at;
                  if (archive && !current.pending && !current.done) {
                    current.outcome = "archived";
                    current.done = true;
                    current.proposal = undefined;
                    current.history.push({
                      role: "system",
                      at: now().getTime(),
                      text: "Closed by carrier",
                    });
                  }
                  await store.save(current);
                });
              }
            }
            const fresh = page.filter(
              (event) => !seen.has(event.ndr_id) && seen.add(event.ndr_id),
            );
            await store.importPage(
              fresh.map((e) => initial(e, demoKey!, status === "closed")),
            );
          }
        }
        lastSync = Date.now();
        syncError = false;
      } finally {
        refreshing = false;
      }
    }
    const sync = () =>
      refresh().catch(() => {
        syncError = true;
        console.warn("Sandbox sync delayed");
      });
    void sync();
    const poll = setInterval(() => {
      void sync();
    }, 180000).unref();
    app.addHook("onClose", async () => {
      shuttingDown = true;
      clearInterval(poll);
    });
    app.addHook("onRequest", async (req, res) => {
      if (
        req.headers.host !== "127.0.0.1:" + (process.env.PORT ?? "3000") &&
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
    app.get("/desk", async (req, res) => {
      if (db) {
        const { rows } = await db.query(
          "SELECT count(*) AS n, coalesce(sum(version),0) AS v FROM rescue.sessions WHERE tenant=$1",
          [tenant],
        );
        const etag =
          '"' +
          [rows[0].n, rows[0].v, refreshing, lastSync, syncError].join("-") +
          '"';
        res.header("ETag", etag);
        if (req.headers["if-none-match"] === etag) return res.code(304).send();
      }
      return {
        refreshing,
        lastSync,
        syncError,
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
          attemptedAt: s.attemptedAt,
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
      };
    });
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
          const i = text.startsWith("I’m")
            ? 0
            : text.startsWith("Please")
              ? 1
              : 2;
          const translated = {
            en: [text, text, text],
            hi: [
              "मैं आपके पार्सल की जानकारी देख रहा हूँ।",
              "कृपया डिलीवरी का दिन बताएं।",
              "मैं कूरियर से पूछता हूँ।",
            ],
            hinglish: [
              "Shipment check kar raha hoon.",
              "Delivery ka din bataiye.",
              "Courier se check karta hoon.",
            ],
            ta: [
              "உங்கள் பார்சல் விவரங்களைப் பார்க்கிறேன்.",
              "டெலிவரி செய்ய வேண்டிய நாளைக் கூறவும்.",
              "கூரியரிடம் விசாரிக்கிறேன்.",
            ],
          };
          s.history.push({
            at: Date.now(),
            role: "operator",
            text: translated[s.locale][i],
          });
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
  if (customer && demoKey)
    registerChat(
      app,
      customer,
      store,
      store.fingerprint(demoKey),
      now,
      turn,
      async (id, locale) =>
        serial(id, async () => {
          const s = await store.get(id);
          if (
            !s ||
            s.stopped ||
            s.done ||
            s.pending ||
            (await store.suppressed(s.contact))
          )
            return;
          s.locale = locale;
          const p = s.proposal;
          const words = copy[locale];
          const text = !p
            ? initialQuestion(s.reason, locale)
            : p.action === "reattempt"
              ? [
                  words.confirm,
                  p.body.date,
                  words.slots[p.body.slot as keyof typeof words.slots] + "?",
                ].join(" ")
              : p.action === "address"
                ? [
                    addressCopy[locale][1],
                    p.body.line1,
                    p.body.landmark,
                    p.body.city,
                    p.body.pincode,
                  ].join(" · ")
                : phrases[locale][p.action === "rto" ? 0 : 1];
          if (!s.owner && s.history.at(-1)?.text !== text)
            s.history.push({ role: "agent", at: now().getTime(), text });
          await store.save(s);
        }),
    );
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
