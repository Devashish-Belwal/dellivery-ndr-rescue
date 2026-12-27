import { activeDemoKey } from "./demo.ts";
import { loadReasoner } from "./semantic.ts";
import Fastify from "fastify";
import { buildApp, policySchema } from "./app.ts";
import { connect } from "./db.ts";
const {
  DESK_SECRET: deskSecret,
  DESK_ORIGIN: deskOrigin,
  CHAT_ORIGIN: chatOrigin,
} = process.env;
if (!deskSecret) throw Error("Missing DESK_SECRET. See README.md for setup.");
if (process.env.NODE_ENV === "production") {
  if (
    !deskOrigin ||
    !chatOrigin ||
    deskOrigin === chatOrigin ||
    ![deskOrigin, chatOrigin].every(
      (s) => new URL(s).origin === s && s.startsWith("https://"),
    )
  )
    throw Error("Production requires separate HTTPS origins");
}
const db = connect();
const customer = Fastify({
  bodyLimit: 8192,
  trustProxy: chatOrigin ? "127.0.0.1" : false,
});
const reason =
  process.env.LOCAL_MODEL === "true" ? await loadReasoner() : undefined;
const app = buildApp({
  reason,
  deskSecret,
  judgeHash: process.env.JUDGE_HASH,
  publicJudge: process.env.PUBLIC_JUDGE_ACCESS === "true",
  analyticsOrigin: process.env.ANALYTICS_ORIGIN,
  deskOrigin,
  chatOrigin,
  policies: policySchema.parse(JSON.parse(process.env.BRAND_POLICIES ?? "{}")),
  enabled: process.env.EVAL_ENABLED === "true",
  db,
  customer,
  demoKey: process.env.DEMO_KEY
    ? await activeDemoKey(db, process.env.DEMO_KEY)
    : undefined,
});
await app.listen({ port: Number(process.env.PORT ?? 3000), host: "127.0.0.1" });
if (process.env.DEMO_KEY)
  await customer.listen({ port: 3001, host: "127.0.0.1" });
console.log("Ready at " + app.listeningOrigin);
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, async () => {
    await customer.close();
    await app.close();
    await db.end();
  });
