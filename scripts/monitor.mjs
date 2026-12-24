// Read-only smoke checks. Never print headers, payloads, database URLs or error objects.
import { activeDemoKey } from "../src/demo.ts";
import { connect } from "../src/db.ts";
import { Store } from "../src/store.ts";
const { DESK_ORIGIN: desk, CHAT_ORIGIN: chat, DEMO_KEY: key } = process.env;
if (!desk || !chat || !key) throw Error("Missing monitoring configuration");
async function check(name, run) {
  try {
    if (!(await run())) throw Error();
  } catch {
    console.error("Unhealthy", name);
    process.exitCode = 1;
  }
}
async function page(url, status, marker) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(10000),
    redirect: "error",
  });
  return (
    res.status === status &&
    res.headers.has("strict-transport-security") &&
    (await res.text()).includes(marker)
  );
}
async function storage() {
  const db = connect();
  try {
    const store = new Store(db);
    const active = await activeDemoKey(db, key);
    const { rows } = await db.query(
      "SELECT id, payload FROM rescue.sessions WHERE tenant=$1 ORDER BY updated DESC LIMIT 1",
      [store.fingerprint(active)],
    );
    return (
      rows.length === 1 &&
      store.decode(rows[0].id, rows[0].payload).tenant ===
        store.fingerprint(active)
    );
  } finally {
    await db.end();
  }
}
await Promise.all([
  check("desk", () => page(desk + "/", 200, "desk.js")),
  check("login gate", () => page(desk + "/desk", 401, "Sign in required")),
  check("customer", () => page(chat + "/", 200, "chat.js")),
  check("encrypted storage", storage),
]);
if (!process.exitCode)
  console.log("Healthy desk, login gate, customer and storage");
