import Fastify from "fastify";
import { buildApp, policySchema } from "./app.ts";
import { connect } from "./db.ts";
const db = connect();
const customer = Fastify({ bodyLimit: 8192 });
const app = buildApp({
  policies: policySchema.parse(JSON.parse(process.env.BRAND_POLICIES ?? "{}")),
  enabled: process.env.EVAL_ENABLED === "true",
  db,
  customer,
  demoKey: process.env.DEMO_KEY,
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
