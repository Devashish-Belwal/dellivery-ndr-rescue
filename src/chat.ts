import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Store } from "./store.ts";

export function registerChat(
  desk: FastifyInstance,
  chat: FastifyInstance,
  store: Store,
  tenant: string,
  now: () => Date,
  turn: (id: string, text: string) => Promise<unknown>,
  changeLanguage: (
    id: string,
    locale: import("./language.ts").Language,
  ) => Promise<void>,
) {
  const key = Buffer.from(store.fingerprint("customer-links:v1"), "hex");
  function grant(id: string) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const payload = cipher.update(
      JSON.stringify({ id, expires: now().getTime() + 86400000 }),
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
      if (pass.expires > now().getTime()) return pass.id as string;
    } catch {
      return;
    }
  }
  desk.post("/desk/link", async (req, res) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.body);
    const s = await store.get(id);
    if (
      s?.tenant !== tenant ||
      s.stopped ||
      (await store.suppressed(s.contact))
    )
      return res.code(404).send();
    return { token: grant(id) };
  });
  chat.addHook("onRequest", async (req, res) => {
    res
      .header("Cache-Control", "no-store")
      .header("Referrer-Policy", "no-referrer")
      .header(
        "Content-Security-Policy",
        "default-src 'self'; base-uri 'none'; frame-ancestors 'none'",
      );
    if (
      req.headers.origin &&
      req.headers.origin !== "http://" + req.headers.host
    )
      return res.code(403).send();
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
    const id = verify(body.data.token);
    if (!id) return res.code(403).send();
    let s = await store.get(id);
    if (!s || s.tenant !== tenant) return res.code(403).send();
    if (body.data.language && !body.data.text) {
      await changeLanguage(id, body.data.language);
      s = (await store.get(id))!;
    }
    if (body.data.text && !s.stopped) {
      await turn(id, body.data.text);
      s = (await store.get(id))!;
    }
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
