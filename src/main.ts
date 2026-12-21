import { buildApp } from "./app.ts";
import { connect } from "./db.ts";
const db = connect();
const app = buildApp({
  enabled: process.env.EVAL_ENABLED === "true",
  db,
  demoKey: process.env.DEMO_KEY,
});
await app.listen({ port: Number(process.env.PORT ?? 3000), host: "127.0.0.1" });
console.log("Ready at " + app.listeningOrigin);
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, async () => {
    await app.close();
    await db.end();
  });
