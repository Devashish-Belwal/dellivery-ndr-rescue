import type { Pool, PoolClient } from "pg";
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
  readonly #listSource: string;
  constructor(db?: Pool, scope?: "analytics") {
    this.#listSource =
      scope === "analytics" ? "rescue_analytics.sessions" : "rescue.sessions";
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
      for (const existing of this.memory.values())
        if (existing.tenant === s.tenant && existing.ndr === s.ndr)
          return structuredClone(existing);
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
    if (!this.db)
      return [...this.memory.values()].some(
        (s) => s.contact === contact && s.stopped,
      );
    return !!(
      await this.db.query(
        "SELECT 1 FROM rescue.sessions WHERE contact=$1 AND stopped LIMIT 1",
        [contact],
      )
    ).rowCount;
  }
  async importPage(input: Session[], client?: PoolClient) {
    if (!input.length) return;
    if (!this.db) {
      for (const s of input) await this.start(s);
      return;
    }
    const writer = client ?? this.db;
    const blocked = new Set(
      (
        await writer.query(
          "SELECT contact FROM rescue.sessions WHERE stopped AND contact=ANY($1::text[])",
          [input.map((s) => s.contact)],
        )
      ).rows.map((r) => r.contact),
    );
    for (const s of input)
      if (blocked.has(s.contact)) {
        s.stopped = true;
        s.history = [];
      }
    await writer.query(
      `INSERT INTO rescue.sessions(id,tenant,ndr,contact,payload,due_at,stopped)
SELECT id,$1,ndr,contact,decode(data,'base64'),due,stopped
FROM unnest($2::uuid[],$3::text[],$4::text[],$5::text[],$6::timestamptz[],$7::boolean[]) AS batch(id,ndr,contact,data,due,stopped)
ON CONFLICT(tenant,ndr) DO NOTHING`,
      [
        input[0].tenant,
        input.map((s) => s.id),
        input.map((s) => s.ndr),
        input.map((s) => s.contact),
        input.map((s) => this.seal(s).toString("base64")),
        input.map((s) => this.due(s)),
        input.map((s) => !!s.stopped),
      ],
    );
  }
  // Only the demo desk calls this, with a tenant-local snapshot of safe summary fields.
  async projectList<T extends { id: string; version: number }>(
    tenant: string,
    previous: readonly T[],
    project: (s: Session) => T,
  ) {
    if (!this.db || !previous.length)
      return (await this.list(tenant)).map(project);
    const known = new Map(previous.map((item) => [item.id, item]));
    const { rows } = await this.db.query(
      `SELECT s.id,
              CASE WHEN prior.version IS DISTINCT FROM s.version THEN s.payload END AS payload
         FROM ${this.#listSource} AS s
         LEFT JOIN unnest($2::uuid[], $3::integer[]) AS prior(id,version) ON prior.id=s.id
        WHERE s.tenant=$1
        ORDER BY s.version DESC,s.updated DESC,s.id`,
      [tenant, previous.map((x) => x.id), previous.map((x) => x.version)],
    );
    return rows.map((r) =>
      r.payload ? project(this.decode(r.id, r.payload)) : known.get(r.id)!,
    );
  }
  async list(tenant: string) {
    if (!this.db)
      return [...this.memory.values()].filter((s) => s.tenant === tenant);
    return (
      await this.db.query(
        `SELECT id,payload FROM ${this.#listSource} WHERE tenant=$1 ORDER BY version DESC,updated DESC,id`,
        [tenant],
      )
    ).rows.map((r) => this.decode(r.id, r.payload));
  }
}
