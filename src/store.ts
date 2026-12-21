import type { Pool } from "pg";
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  createHmac,
} from "node:crypto";
import type { Session } from "./app.ts";

export class Store {
  db?: Pool;
  key: Buffer;
  memory = new Map<string, Session>();
  constructor(db?: Pool) {
    this.db = db;
    this.key = db
      ? Buffer.from(process.env.DATA_KEY ?? "", "hex")
      : randomBytes(32);
    if (this.key.length !== 32) throw Error("Invalid DATA_KEY");
  }
  fingerprint(s: string) {
    return createHmac("sha256", this.key).update(s).digest("hex");
  }
  seal(s: Session) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    cipher.setAAD(Buffer.from(s.id));
    const data = Buffer.concat([
      cipher.update(JSON.stringify(s)),
      cipher.final(),
    ]);
    return Buffer.concat([iv, cipher.getAuthTag(), data]);
  }
  decode(id: string, b: Buffer): Session {
    const cipher = createDecipheriv("aes-256-gcm", this.key, b.subarray(0, 12));
    cipher.setAAD(Buffer.from(id));
    cipher.setAuthTag(b.subarray(12, 28));
    return JSON.parse(
      Buffer.concat([cipher.update(b.subarray(28)), cipher.final()]).toString(),
    );
  }
  async get(id: string) {
    if (!this.db) return structuredClone(this.memory.get(id));
    const { rows } = await this.db.query(
      "SELECT payload FROM rescue.sessions WHERE id=$1",
      [id],
    );
    return rows.length ? this.decode(id, rows[0].payload) : undefined;
  }
  due(s: Session) {
    if (
      s.stopped ||
      s.done ||
      s.owner ||
      s.pending ||
      s.history.some((m) => m.role !== "agent")
    )
      return null;
    return new Date(s.created + (s.reminded ? 90 : 30) * 60000);
  }
  async start(s: Session) {
    if (!this.db) {
      this.memory.set(s.id, structuredClone(s));
      return s;
    }
    const { rows } = await this.db.query(
      `INSERT INTO rescue.sessions(id,tenant,ndr,contact,payload,due_at) VALUES($1,$2,$3,$4,$5,$6)
ON CONFLICT(tenant,ndr) DO UPDATE SET ndr=excluded.ndr RETURNING id,payload`,
      [s.id, s.tenant, s.ndr, s.contact, this.seal(s), this.due(s)],
    );
    return this.decode(rows[0].id, rows[0].payload);
  }
  async save(s: Session) {
    const previous = s.version++;
    if (!this.db) {
      this.memory.set(s.id, structuredClone(s));
      return;
    }
    const result = await this.db.query(
      `UPDATE rescue.sessions SET version=version+1,payload=$1,pending=$2,updated=now(),stopped=$3,due_at=$6 WHERE id=$4 AND version=$5`,
      [
        this.seal(s),
        !!s.pending,
        s.stopped ?? false,
        s.id,
        previous,
        this.due(s),
      ],
    );
    if (!result.rowCount) throw Error("Concurrent update");
  }
  async suppressed(contact: string) {
    if (!this.db) return false;
    return !!(
      await this.db.query(
        "SELECT 1 FROM rescue.sessions WHERE contact=$1 AND stopped LIMIT 1",
        [contact],
      )
    ).rowCount;
  }
  async list(tenant: string) {
    if (!this.db) return [];
    return (
      await this.db.query(
        "SELECT id,payload FROM rescue.sessions WHERE tenant=$1 ORDER BY updated DESC LIMIT 100",
        [tenant],
      )
    ).rows.map((r) => this.decode(r.id, r.payload));
  }
}
