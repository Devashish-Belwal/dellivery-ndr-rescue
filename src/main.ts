import { buildApp } from "./app.ts";
const app = buildApp({ enabled: process.env.EVAL_ENABLED === "true" });
await app.listen({ port: Number(process.env.PORT ?? 3000), host: "127.0.0.1" });
console.log("Ready at " + app.listeningOrigin);
