import { buildAnalytics } from "./analytics-app.ts";
import { Store } from "./store.ts";
import { connect } from "./db.ts";

const db = connect();
const origin = process.env.ANALYTICS_ORIGIN;
if (
  !origin ||
  new URL(origin).origin !== origin ||
  !origin.startsWith("https://")
)
  throw Error("Set ANALYTICS_ORIGIN to the HTTPS origin");
const app = buildAnalytics({
  origin,
  store: new Store(db, "analytics"),
  deskSecret: process.env.DESK_SECRET ?? "",
  judgeHash: process.env.JUDGE_HASH,
  publicJudge: process.env.PUBLIC_JUDGE_ACCESS === "true",
  deskOrigin: process.env.DESK_ORIGIN,
  async active(parent) {
    const r = await fetch("http://127.0.0.1:3000/internal/analytics-active", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ parent }),
      redirect: "error",
      signal: AbortSignal.timeout(3000),
    });
    if (r.status === 401) return false;
    if (r.status !== 204) throw Error("Desk unavailable");
    return true;
  },
  async redeem(code) {
    const response = await fetch(
      "http://127.0.0.1:3000/internal/redeem-analytics",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code }),
        redirect: "error",
        signal: AbortSignal.timeout(3000),
      },
    );
    if (!response.ok) return;
    const grant = (await response.json()) as import("./security.ts").Grant;
    if (
      (grant.role === "operator" || grant.role === "judge") &&
      Number.isFinite(grant.until) &&
      typeof grant.parent === "string" &&
      /^[a-f0-9]{64}$/.test(grant.parent)
    )
      return grant;
  },
  async resolveTenant() {
    const { rows } = await db.query("SELECT tenant FROM rescue_analytics.demo");
    return rows[0]?.tenant;
  },
});
app.addHook("onClose", async () => db.end());
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => void app.close());
await app.listen({ host: "127.0.0.1", port: 3002 });
