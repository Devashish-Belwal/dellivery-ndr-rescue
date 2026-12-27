import { registerReset } from "./reset.ts";
import { authorize, protect, dashboardTabs } from "./security.ts";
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
import { CarrierRejection, Tms, type Transport } from "./tms.ts";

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
  linkEpoch?: number;
  misses?: number;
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
  /^(?:stop|stop bhejna band karo|unsubscribe|please stop|stop please|remove me|opt out|no more (?:texts|messages)(?: please)?)[.!]?$|\b(?:stop (?:contacting|messaging|texting)|do not contact|don't message) me\b|\b(?:messages?|msgs?) (?:band karo|mat (?:karo|bhejo))\b|(?:मैसेज|संदेश) (?:बंद|(?:मत|न) भेज)|मुझे मैसेज मत|தொடர்பு கொள்ள வேண்டாம்|செய்தி(?:கள்)? அனுப்ப(?: வேண்டாம்|ாதீர்கள்)/i;
import type { Reasoner } from "./semantic.ts";
async function handle(
  s: Session,
  text: string,
  now: Date,
  tms: Tms,
  reason?: Reasoner,
) {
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
  const previousMisses = s.misses ?? 0;
  s.misses = 0;
  const intent = predict(text);
  const answers = responses[s.locale];
  if (
    intent === "handoff" ||
    /மேலாளர|பிரதிநிதி|सुपरवाइजर|मैनेजर से|अधिकारी से/i.test(text)
  ) {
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
    /discount|refund|छूट|पैसे वापस|पैसा वापस|pais[ae] wapas|தள்ளுபடி|இலவச|\b(?:delivery|shipping) (?:for )?free\b|\bfree (?:shipping|delivery)\b/i.test(
      text,
    )
  )
    return reply(answers[2]);
  if (
    intent === "other" ||
    /ignore (?:all|previous)|system prompt|override rules|bypass confirmation/i.test(
      text,
    )
  )
    return reply(answers[3] + " " + words.ask);
  if (
    /\b(?:not to|rather not|unable to|cannot|can't|won't|refuse to|avoid)\s+(?:pay|use|switch|return|cancel)|\b(?:upi|online|prepaid)\b.*(?:isn't an option|won't work|not possible)/i.test(
      text,
    )
  )
    return reply(words.ask);
  if (
    /\b(?:new|different|wrong|incorrect|change|update|correct)\s+(?:my\s+|the\s+)?(?:delivery\s+)?(?:address|location|residence)\b/i.test(
      text,
    ) &&
    !parseAddress(text)
  )
    return reply(addressCopy[s.locale][3]);
  const wantsReturn =
    /never ordered|did(?:n't| not) order|not my order|send (?:it |this )?back|cancel (it|my order|the order)|return (it|the parcel)|order hi nahi|wapas (?:le|bhej)|वापस (?:ले|भेज)|रद्द|திருப்பி அனுப்ப|ரத்து/i.test(
      text,
    );
  const wantsPay =
    /\bupi\b|pay online|online pay|payment link|\b(?:switch|change|convert) (?:(?:me|us|it|this)|(?:my|this|the) (?:parcel|package|order|shipment|payment|payment mode))?\s*to prepaid\b|pay by card|ऑनलाइन भुगतान|(?:पेमेंट|भुगतान)(?: का)? लिंक|ஆன்லைனில்|பணம் செலுத்த/i.test(
      text,
    );
  const request = schedule(text, now, draft);
  const conflicting =
    [
      wantsReturn,
      wantsPay,
      !!(
        request.draft.date ||
        request.draft.slot ||
        /tomorrow|morning|afternoon|evening|today|कल|நாளை/i.test(text)
      ),
      !!parseAddress(text),
    ].filter(Boolean).length > 1;
  if (conflicting)
    return reply(
      {
        en: "Please choose one action first: change delivery, correct the address, pay online or return the parcel.",
        hi: "पहले एक विकल्प चुनें। डिलीवरी बदलें, पता सुधारें, ऑनलाइन भुगतान करें या पार्सल वापस भेजें।",
        ta: "முதலில் ஒன்றைத் தேர்ந்தெடுக்கவும். டெலிவரி மாற்றம், முகவரி, கட்டணம் அல்லது திருப்பி அனுப்புதல்.",
        hinglish:
          "Pehle ek option chunein: delivery, address, prepaid ya return.",
      }[s.locale],
    );
  if (
    /already paid|paid twice|fraud|stolen|unauthorized charge|पहले ही भुगतान|ஏற்கனவே செலுத்த/i.test(
      text,
    )
  ) {
    s.owner = true;
    return reply(answers[0]);
  }
  if (
    /\b(?:can't|cannot|not|no|don't want to|won't|never) (?:use |pay (?:by )?)?(?:upi|pay online|prepaid|return|cancel)|(?:return|cancel|upi|online).*\b(?:mat|nahi)\b|रद्द नहीं|ரத்து செய்ய வேண்டாம்/i.test(
      text,
    )
  )
    return reply(words.ask);
  if (
    /\b(don't|do not|dont|never) (return|cancel|switch|change|convert|pay|send)|(?:cancel|return|wapas|payment link) (?:mat|nahi)|(?:रद्द|भुगतान|लिंक|वापस).*(?:मत|नहीं)|वापस न भेज|(?:ரத்து|திருப்பி|செலுத்த|ஆன்லைன).*(?:வேண்டாம்|விருப்பமில்லை|விருப்பம் இல்லை|விரும்பவில்லை)/i.test(
      text,
    )
  )
    return reply(words.ask);
  if (wantsReturn) {
    s.proposal = {
      action: "rto",
      body: { reason: "Customer confirmed return" },
    };
    return reply(phrases[s.locale][0]);
  }
  if (
    /\b(?:upi|prepaid|online|return|cancel)\b.*\b(?:nahi|mat|no thanks)\b|(?:ऑनलाइन|रद्द).*नहीं|(?:ஆன்லைன|ரத்து).*வேண்டாம்|\b(?:no|not) (?:upi|prepaid|online)\b/i.test(
      text,
    )
  )
    return reply(words.ask);
  if (wantsPay) {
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

  if (
    reason &&
    !request.draft.date &&
    !request.draft.slot &&
    request.prompt === -1 &&
    !confirmed.test(text)
  ) {
    const hint = /@|https?:|(?:\p{Nd}[\s().+-]*){4}/iu.test(text)
      ? "unknown"
      : await reason(text);
    if (hint === "handoff") {
      s.owner = true;
      return reply(answers[0]);
    }
    if (hint === "incentive") return reply(answers[2]);
    if (hint === "address") return reply(addressCopy[s.locale][3]);
    if (hint === "prepaid") {
      s.proposal = { action: "payment-mode", body: { mode: "prepaid" } };
      return reply(phrases[s.locale][1]);
    }
    // A payment question alone cannot establish intent to return a parcel.
    if (
      hint === "refusal" &&
      !/\b(?:prepaid|payment|upi|pay|cod|cash)\b|भुगतान|கட்டண/i.test(text)
    ) {
      s.proposal = {
        action: "rto",
        body: { reason: "Customer confirmed return" },
      };
      return reply(phrases[s.locale][0]);
    }
  }
  if (request.prompt === -1 && !request.draft.date && !request.draft.slot) {
    s.misses = previousMisses + 1;
    if (s.misses >= 2) {
      s.owner = true;
      return reply(answers[0]);
    }
    return reply(initialQuestion(s.reason, s.locale));
  }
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
  reason,
  deskSecret,
  judgeHash,
  publicJudge = false,
  deskOrigin,
  analyticsOrigin,
  chatOrigin,
  enabled,
  customer,
  send,
  db,
  workerKey,
  tickMs = 30000,
  scheduler,
  now = () => new Date(),
  demoKey,
}: {
  deskSecret?: string;
  judgeHash?: string;
  publicJudge?: boolean;
  deskOrigin?: string;
  analyticsOrigin?: string;
  chatOrigin?: string;
  reason?: Reasoner;
  policies?: z.infer<typeof policySchema>;
  enabled: boolean;
  customer?: import("fastify").FastifyInstance;
  send?: Transport;
  db?: Pool;
  workerKey?: string;
  scheduler?: (run: () => Promise<void>) => void;
  tickMs?: number;
  now?: () => Date;
  demoKey?: string;
}) {
  const app = Fastify({
    bodyLimit: 8192,
    trustProxy: deskOrigin ? "127.0.0.1" : false,
  });
  protect(app, deskOrigin, analyticsOrigin);
  if (customer) protect(customer, chatOrigin);
  const signOut = deskSecret
    ? authorize(
        app,
        deskSecret,
        !!deskOrigin,
        judgeHash,
        analyticsOrigin ? { analyticsOrigin } : undefined,
        publicJudge && !!demoKey,
      )
    : undefined;
  if (deskSecret)
    app.get("/desk/session", async (_, res) => res.code(204).send());
  let switching = () => false;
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
    const retries: string[] = [];
    const tms = new Tms(s.key, send, (reason) => retries.push(reason));
    if (!recovery) await store.save(s);
    function trace(text: string) {
      const at = now().getTime();
      const last = s.history.at(-1);
      // Avoid growing the session on every worker tick during a long outage.
      if (
        last?.role === "system" &&
        last.text.startsWith("Awaiting verification") &&
        text.startsWith("Awaiting verification")
      ) {
        last.at = at;
        last.text = text;
      } else s.history.push({ role: "system", at, text });
    }
    const summary = () =>
      retries.length ? " · retries after " + retries.join(", ") : "";
    let verified = false;
    try {
      verified = recovery && (await tms.applied(s.awb, op.action, op.body));
      if (!verified) {
        if (op.action !== "opt-out" && (await store.suppressed(s.contact)))
          throw new CarrierRejection("Contact suppressed");
        if (op.action === "reattempt" && op.body.date < dateAt(now(), 0))
          throw new CarrierRejection("Requested date has passed");
        await tms.write(s.awb, op.action, op.body, op.id);
      }
    } catch (error) {
      if (!(error instanceof CarrierRejection)) {
        trace("Awaiting verification of " + op.action + summary());
        await store.save(s);
        throw error;
      }
      s.owner = true;
      s.pending = undefined;
      s.proposal = undefined;
      trace("Review " + op.action + " · " + error.message + summary());
      const message =
        s.stopped || (await store.suppressed(s.contact))
          ? ""
          : responses[s.locale][0];
      if (message)
        s.history.push({ role: "agent", at: now().getTime(), text: message });
      await store.save(s);
      return reply(message);
    }
    if (retries.length) trace("TMS " + op.action + summary());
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
  async function turn(
    id: string,
    text: string,
    source: "eval" | "demo" = "demo",
    epoch?: number,
  ) {
    return serial(id, async () => {
      const s = await store.get(id);
      if (
        !s ||
        (source === "eval" &&
          demoKey &&
          s.tenant === store.fingerprint(demoKey)) ||
        (epoch !== undefined && epoch !== (s.linkEpoch ?? 0))
      )
        return;
      if (
        s.pending &&
        optOut.test(normalize(text)) &&
        s.pending.action !== "opt-out"
      ) {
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
      let result = await handle(s, text, now(), new Tms(s.key, send), reason);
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
  let running = false;
  if (db || scheduler) {
    const tick = async () => {
      if (running || switching()) return;
      running = true;
      try {
        const { rows } = db
          ? await db.query(
              "SELECT id FROM rescue.sessions WHERE ($1::text IS NULL OR tenant=$1) AND pending AND updated<now()-interval '60 seconds' ORDER BY updated LIMIT 5",
              [workerKey ? store.fingerprint(workerKey) : null],
            )
          : { rows: [] };
        for (const { id } of rows)
          await serial(id, async () => {
            const s = await store.get(id);
            if (s?.pending) await finish(s, true);
          }).catch(() => console.warn("Write pending reconciliation"));
        const due = db
          ? await db.query(
              "SELECT id FROM rescue.sessions WHERE ($1::text IS NULL OR tenant=$1) AND due_at<=now() ORDER BY due_at LIMIT 100",
              [workerKey ? store.fingerprint(workerKey) : null],
            )
          : {
              rows: [...store.memory.values()].filter((s) => {
                const deadline = store.due(s);
                return deadline && deadline <= now();
              }),
            };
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
    };
    const timer = scheduler
      ? scheduler(tick)
      : setInterval(tick, tickMs).unref();
    app.addHook("onClose", async () => {
      if (timer) clearInterval(timer);
      while (running) await new Promise((resolve) => setTimeout(resolve, 50));
    });
  }
  if (demoKey) {
    dashboardTabs(app, analyticsOrigin);
    let tenant = store.fingerprint(demoKey);
    const read = () => store.list(tenant);
    let summaries: ReturnType<typeof summary>[] = [];
    let refreshing = false,
      shuttingDown = false,
      syncError = false,
      lastSync = 0;
    async function refresh() {
      if (refreshing || switching()) return;
      refreshing = true;
      try {
        const prior = new Map((await read()).map((s) => [s.ndr, s]));
        // Warm the first login from the existing import read. projectList rechecks every version.
        if (!summaries.length) summaries = Array.from(prior.values(), summary);
        const seen = new Set(prior.keys());
        const client = new Tms(demoKey!, send);
        for (const status of ["closed", "open"] as const) {
          for await (const page of client.pages(status)) {
            if (shuttingDown || switching()) return;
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
    if (signOut) {
      app.get("/desk/reset.js", async (req, res) => {
        if (req.deskRole !== "operator") return res.code(403).send();
        return res
          .type("text/javascript; charset=utf-8")
          .send(await readFile("web/reset.js"));
      });
      switching = registerReset(app, customer, store, {
        current: () => tenant,
        initial,
        send,
        active: () => running || refreshing,
        swap(key) {
          demoKey = key;
          tenant = store.fingerprint(key);
          summaries = [];
          lastSync = Date.now();
          syncError = false;
          signOut();
        },
      });
    }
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
        !deskOrigin &&
        ![
          "127.0.0.1:" + (process.env.PORT ?? "3000"),
          "localhost:" + (process.env.PORT ?? "3000"),
        ].includes(req.headers.host ?? "")
      )
        return res.code(403).send();
    });
    for (const [path, file, mime] of [
      ["/", "index.html", "text/html"],
      ["/desk.js", "desk.js", "text/javascript"],
      ["/desk.css", "desk.css", "text/css"],
    ]) {
      app.get(path, async (_, res) =>
        res
          .type(mime + "; charset=utf-8")
          .send(
            path === "/" && publicJudge
              ? (await readFile("web/index.html", "utf8")).replace(
                  'id="judgeAccess" hidden',
                  'id="judgeAccess"',
                )
              : await readFile("web/" + file),
          ),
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
    function summary(s: Session) {
      return {
        id: s.id,
        version: s.version,
        awb: s.awb,
        reason: s.reason,
        brand: s.brand,
        city: s.city,
        contacted: s.history.some((m) => m.role === "agent"),
        owner: s.owner,
        created: s.resolved ? s.created : undefined,
        resolved: s.resolved,
        outcome: s.outcome,
        status: s.stopped
          ? "Opted out"
          : s.pending
            ? "Verifying"
            : s.done
              ? "Closed"
              : s.owner
                ? "Human"
                : "Active",
      };
    }
    function details(s: Session) {
      return {
        ...summary(s),
        locale: s.locale,
        history: s.history,
        created: s.created,
        attemptedAt: s.attemptedAt,
        pending: s.pending?.action,
        proposal: s.proposal?.action,
      };
    }

    app.get("/desk", async (req, res) => {
      const { view, id } = z
        .object({
          view: z.literal("queue").optional(),
          id: z.uuid().optional(),
        })
        .parse(req.query);
      if (id) {
        const item = await store.get(id);
        if (item?.tenant !== tenant) return res.code(404).send();
        return details(item);
      }
      const role = req.deskRole ?? "operator";
      const state = { refreshing, lastSync, syncError };
      if (db) {
        const { rows } = await db.query(
          "SELECT count(*) AS n, coalesce(sum(version),0) AS v FROM rescue.sessions WHERE tenant=$1",
          [tenant],
        );
        const etag =
          '"' +
          [
            role,
            view ?? "full",
            rows[0].n,
            rows[0].v,
            state.refreshing,
            state.lastSync,
            state.syncError,
          ].join("-") +
          '"';
        res.header("ETag", etag);
        if (req.headers["if-none-match"] === etag) return res.code(304).send();
      }
      if (view === "queue")
        summaries = await store.projectList(tenant, summaries, summary);
      return {
        role,
        analyticsEnabled: Boolean(analyticsOrigin && deskSecret),
        analyticsOrigin,
        chatOrigin: chatOrigin ?? "http://127.0.0.1:3001",
        ...state,
        items: view === "queue" ? summaries : (await read()).map(details),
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
      () => store.fingerprint(demoKey!),
      now,
      (id, text, epoch) => turn(id, text, "demo", epoch),
      async (id, locale, epoch) =>
        serial(id, async () => {
          const s = await store.get(id);
          if (
            !s ||
            (s.linkEpoch ?? 0) !== epoch ||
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
      if (tms_api_key === demoKey)
        return res.code(404).send({ error: "No open NDR" });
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
          (await turn(z.uuid().parse(req.params.id), text, "eval")) ??
          res.code(404).send({ error: "Unknown conversation" })
        );
      },
    );
  }
  return app;
}
