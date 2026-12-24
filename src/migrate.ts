import { provisionReset } from "./demo.ts";
import { connect } from "./db.ts";
const db = connect();
try {
  await db.query(`BEGIN;
CREATE SCHEMA IF NOT EXISTS rescue;
CREATE TABLE IF NOT EXISTS rescue.sessions(
id uuid PRIMARY KEY, tenant text NOT NULL, ndr text NOT NULL, contact text NOT NULL,
version integer NOT NULL DEFAULT 0, payload bytea NOT NULL, pending boolean NOT NULL DEFAULT false,
stopped boolean NOT NULL DEFAULT false, updated timestamptz NOT NULL DEFAULT now(), UNIQUE(tenant,ndr));
ALTER TABLE rescue.sessions ADD COLUMN IF NOT EXISTS due_at timestamptz;
CREATE INDEX IF NOT EXISTS rescue_due ON rescue.sessions(due_at) WHERE due_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS rescue_pending ON rescue.sessions(updated) WHERE pending;
CREATE INDEX IF NOT EXISTS rescue_stopped ON rescue.sessions(contact) WHERE stopped;
CREATE INDEX IF NOT EXISTS rescue_queue ON rescue.sessions(tenant,updated DESC);
COMMIT;`);
  await provisionReset(db, process.env.DEMO_KEY, process.env.RESET_TOKEN);
  console.log("rescue schema ready");
} finally {
  await db.end();
}
