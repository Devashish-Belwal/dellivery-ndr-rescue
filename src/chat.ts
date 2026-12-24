import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Store } from "./store.ts";

export function registerChat(
  desk: FastifyInstance,
  chat: FastifyInstance,
  store: Store,
  tenant: () => string,
  now: () => Date,
  turn: (id: string, text: string, epoch: number) => Promise<unknown>,
  changeLanguage: (
    id: string,
    locale: import("./language.ts").Language,
    epoch: number,
  ) => Promise<void>,
) {
  const key = Buffer.from(store.fingerprint("customer-links:v1"), "hex");
  function grant(id: string, epoch: number) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const payload = cipher.update(
      JSON.stringify({ id, epoch, expires: now().getTime() + 86400000 }),
    );
    return Buffer.concat([
      iv,
      payload,
      cipher.final(),
      cipher.getAuthTag(),
    ]).toString("base64url");
  }
  function verify(token: string) {
    try {
      const raw = Buffer.from(token, "base64url");
      if (raw.toString("base64url") !== token) return;
      const cipher = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
      cipher.setAuthTag(raw.subarray(-16));
      const pass = JSON.parse(
        Buffer.concat([
          cipher.update(raw.subarray(12, -16)),
          cipher.final(),
        ]).toString(),
      );
      if (pass.expires > now().getTime())
        return pass as { id: string; epoch: number };
    } catch {
      return;
    }
  }
  desk.post("/desk/link", async (req, res) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.body);
    const s = await store.get(id);
    if (
      s?.tenant !== tenant() ||
      s.stopped ||
      (await store.suppressed(s.contact))
    )
      return res.code(404).send();
    return { token: grant(id, s.linkEpoch ?? 0) };
  });

  desk.post("/desk/revoke", async (req, res) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.body);
    const s = await store.get(id);
    if (!s || s.tenant !== tenant()) return res.code(404).send();
    s.linkEpoch = (s.linkEpoch ?? 0) + 1;
    s.history.push({
      at: now().getTime(),
      role: "system",
      text: "Previous customer links revoked",
    });
    await store.save(s);
    return { ok: true };
  });
  for (const [path, file, mime] of [
    ["/", "chat.html", "text/html"],
    ["/chat.css", "chat.css", "text/css"],
    ["/chat.js", "chat.js", "text/javascript"],
  ]) {
    chat.get(path, async (_, res) =>
      res.type(mime + "; charset=utf-8").send(await readFile("web/" + file)),
    );
  }
  chat.setErrorHandler(async (_, __, res) =>
    res
      .code(503)
      .send({ error: "Please check your conversation before retrying." }),
  );
  chat.post("/chat", async (req, res) => {
    const body = z
      .object({
        token: z.string().max(256),
        language: z.enum(["hi", "ta", "en", "hinglish"]).optional(),
        text: z.string().trim().min(1).max(1000).optional(),
      })
      .strict()
      .safeParse(req.body);
    if (!body.success) return res.code(400).send();
    const pass = verify(body.data.token);
    const id = pass?.id;
    if (!id) return res.code(403).send();
    let s = await store.get(id);
    if (!s || s.tenant !== tenant() || pass.epoch !== (s.linkEpoch ?? 0))
      return res.code(403).send();
    if (body.data.language && !body.data.text) {
      await changeLanguage(id, body.data.language, pass.epoch);
      s = (await store.get(id))!;
    }
    if (body.data.text && !s.stopped) {
      await turn(id, body.data.text, pass.epoch);
      s = (await store.get(id))!;
    }
    if (!s || (s.linkEpoch ?? 0) !== pass.epoch) return res.code(403).send();
    return {
      brand: s.brand,
      ending: s.awb.slice(-4),
      locale: s.locale,
      closed: !!(s.done || s.stopped),
      owner: !!s.owner,
      confirm: !!s.proposal && !s.pending,
      pending: !!s.pending,
      reason: s.reason,
      messages: s.history.filter((m) => m.role !== "system"),
    };
  });
}
