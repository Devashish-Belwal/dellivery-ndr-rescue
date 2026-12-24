import type { FastifyInstance, FastifyRequest } from "fastify";
import { timingSafeEqual, randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import type { Session } from "./app.ts";
import { tokenHash } from "./demo.ts";
import type { Store } from "./store.ts";
import { Tms, type Ndr, type Transport } from "./tms.ts";

const route = "/desk/reset";
const request = z
  .object({
    scope: z.enum(["demo", "all"]),
    generation: z.uuid(),
    confirm: z.string(),
  })
  .strict();
const count = 2000;
export function registerReset(
  app: FastifyInstance,
  customer: FastifyInstance | undefined,
  store: Store,
  config: {
    current: () => string;
    initial: (e: Ndr, key: string) => Session;
    active: () => boolean;
    swap: (key: string) => void;
    send?: Transport;
  },
) {
  let preparing = false,
    switching = false;
  const inflight = new Set<FastifyRequest>();
  for (const server of [app, customer]) {
    if (!server) continue;
    server.addHook("onRequest", async (req, res) => {
      if ([route, "/health"].includes(req.routeOptions.url ?? "")) return;
      if (switching)
        return res
          .code(503)
          .header("Retry-After", "3")
          .send({ error: "Demo switching" });
      inflight.add(req);
    });
    server.addHook("onResponse", async (req) => {
      inflight.delete(req);
    });
    server.addHook("onRequestAbort", async (req) => {
      inflight.delete(req);
    });
  }
  app.route({
    method: ["GET", "POST"],
    url: route,
    handler: async (req, res) => {
      const token = req.headers["x-reset-token"],
        db = store.db;
      if (
        req.deskRole !== "operator" ||
        !db ||
        typeof token !== "string" ||
        !/^[A-Za-z0-9_-]{43,128}$/.test(token)
      )
        return res.code(403).send();
      const tenant = config.current();
      const {
        rows: [state],
      } = await db.query(
        "SELECT generation, token_hash FROM rescue.demo_state WHERE tenant=$1",
        [tenant],
      );
      if (
        !state?.token_hash ||
        !timingSafeEqual(
          Buffer.from(state.token_hash),
          Buffer.from(tokenHash(token)),
        )
      )
        return res.code(403).send();
      const {
        rows: [stats],
      } = await db.query(
        `SELECT count(*)::int AS total,count(*) FILTER(WHERE tenant=$1)::int AS demo,
     count(*) FILTER(WHERE pending)::int AS pending,count(*) FILTER(WHERE tenant=$1 AND pending)::int AS demo_pending FROM rescue.sessions`,
        [tenant],
      );
      if (req.method === "GET")
        return { ...stats, generation: state.generation, preparing };
      const input = request.safeParse(req.body);
      if (
        !input.success ||
        input.data.confirm !== "RESET " + input.data.scope.toUpperCase()
      )
        return res
          .code(400)
          .send({ error: "Exact scope confirmation required" });
      const all = input.data.scope === "all";
      if (
        preparing ||
        input.data.generation !== state.generation ||
        (all ? stats.pending : stats.demo_pending)
      )
        return res
          .code(409)
          .send({ error: "Stale preview, reset running or unresolved writes" });
      preparing = true;
      try {
        // Create once. Never retry an ambiguous non-idempotent tenant creation.
        const response = await (config.send ?? fetch)(
          new Request(
            "https://d2fx6o52qv8n2b.cloudfront.net/v1/sandbox/tenants",
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ name: "rescue-" + randomUUID() }),
              redirect: "error",
              signal: AbortSignal.timeout(15000),
            },
          ),
        );
        if (!response.ok) throw Error();
        const key = z
          .object({ api_key: z.string().regex(/^[!-~]{1,512}$/) })
          .parse(await response.json()).api_key;
        const next = store.fingerprint(key);
        if (next === tenant) throw Error();
        const events = new Map<string, Ndr>(),
          awbs = new Set<string>();
        for await (const page of new Tms(key, config.send).pages()) {
          for (const event of page) {
            if (
              !event.awb ||
              !event.ndr_id ||
              events.has(event.ndr_id) ||
              awbs.has(event.awb) ||
              events.size >= count
            )
              throw Error();
            events.set(event.ndr_id, event);
            awbs.add(event.awb);
          }
        }
        if (events.size !== count) throw Error();
        switching = true;
        const deadline = Date.now() + 105000;
        while (inflight.size || config.active()) {
          if (Date.now() > deadline)
            return res
              .code(409)
              .send({ error: "Still busy. Check status before retrying." });
          await sleep(50);
        }
        const client = await db.connect();
        let generation: string;
        try {
          await client.query("BEGIN");
          await client.query("SET LOCAL lock_timeout='5s'");
          await client.query("SELECT pg_advisory_xact_lock(73458216)");
          if (
            (
              await client.query(
                "SELECT 1 FROM rescue.sessions WHERE tenant=$1 LIMIT 1",
                [next],
              )
            ).rowCount
          )
            throw Error();
          await store.importPage(
            [...events.values()].map((event) => config.initial(event, key)),
            client,
          );
          const result = await client.query(
            "SELECT rescue.activate_demo($1,$2,$3,$4) AS generation",
            [state.generation, next, token, all],
          );
          generation = result.rows[0].generation;
          await client.query("COMMIT");
        } catch (err) {
          await client.query("ROLLBACK");
          throw err;
        } finally {
          client.release();
        }
        config.swap(key);
        console.info("Sandbox reset completed", input.data.scope, count);
        return {
          scope: input.data.scope,
          generation,
          shipments: count,
          signedOut: true,
        };
      } catch (err) {
        if ((err as { code?: string }).code === "P2001")
          return res
            .code(409)
            .send({ error: "Unresolved writes or invalid replacement" });
        return res.code(502).send({
          error:
            "Reset not confirmed. Check the current generation before retrying.",
        });
      } finally {
        preparing = switching = false;
      }
    },
  });
  return () => switching;
}
