import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { Pool } from "pg";
import { Store } from "./store.ts";

export function tokenHash(value: string) {
  return createHash("sha256").update(value).digest("hex");
}
export async function provisionReset(
  db: Pool,
  bootstrap?: string,
  token?: string,
) {
  if (
    token &&
    (!/^[A-Za-z0-9_-]{43,128}$/.test(token) ||
      token === process.env.DESK_SECRET)
  )
    throw Error("Use a dedicated random reset token");
  const sql = await readFile(new URL("reset.sql", import.meta.url), "utf8");
  const c = await db.connect();
  try {
    await c.query("BEGIN");
    await c.query(sql);
    if (bootstrap)
      await c.query(
        `INSERT INTO rescue.demo_state (tenant,token_hash) VALUES($1,$2)
   ON CONFLICT(singleton) DO UPDATE SET token_hash=coalesce(excluded.token_hash,rescue.demo_state.token_hash)`,
        [new Store(db).fingerprint(bootstrap), token ? tokenHash(token) : null],
      );
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}

// The current key remains in the encrypted session, never a plaintext settings table.
export async function activeDemoKey(db: Pool, bootstrap: string) {
  const store = new Store(db);
  const {
    rows: [state],
  } = await db.query(
    "SELECT tenant,anchor FROM rescue.demo_state WHERE singleton",
  );
  if (!state) return bootstrap;
  if (!state.anchor && state.tenant === store.fingerprint(bootstrap))
    return bootstrap;
  const row = state.anchor && (await store.get(state.anchor));
  if (!row || store.fingerprint(row.key) !== state.tenant)
    throw Error("Cannot resolve active demo");
  return row.key as string;
}
