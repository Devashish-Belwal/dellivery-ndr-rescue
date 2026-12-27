import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import { readFileSync } from "node:fs";
import cookie from "@fastify/cookie";
import limit from "@fastify/rate-limit";
import { randomBytes, timingSafeEqual, createHash } from "node:crypto";

function digest(value: string) {
  return createHash("sha256").update(value).digest();
}
export function protect(
  app: FastifyInstance,
  origin?: string,
  peerOrigin?: string,
) {
  const connections = peerOrigin
    ? " connect-src 'self' " +
      new URL(peerOrigin).origin +
      "; frame-src " +
      new URL(peerOrigin).origin +
      ";"
    : "";
  app.register(limit, { global: false, cache: 5000 });
  let login: ReturnType<typeof app.createRateLimit>, general: typeof login;
  app.addHook("onReady", async () => {
    login = app.createRateLimit({ max: 6, timeWindow: 60000 });
    general = app.createRateLimit({ max: 180, timeWindow: 60000 });
  });
  app.addHook("onRequest", async (req, res) => {
    res
      .header("Cache-Control", "no-store")
      .header("X-Content-Type-Options", "nosniff")
      .header("Referrer-Policy", "no-referrer")
      .header("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
      .header(
        "Content-Security-Policy",
        "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none';" +
          connections,
      );
    if (origin) res.header("Strict-Transport-Security", "max-age=31536000");
    const budget = await (
      req.routeOptions.url === "/desk/login" ? login : general
    )(req);
    if (!budget.isAllowed && budget.isExceeded)
      return res
        .header("Retry-After", String(budget.ttlInSeconds))
        .code(429)
        .send({ error: "Please try later" });
    // Allow the paired dashboard to revoke its session on sign-out.
    if (
      peerOrigin &&
      req.headers.origin === peerOrigin &&
      req.method === "POST" &&
      req.routeOptions.url === "/desk/logout"
    ) {
      res
        .header("Access-Control-Allow-Origin", peerOrigin)
        .header("Access-Control-Allow-Credentials", "true")
        .header("Vary", "Origin");
      return;
    }
    if (
      req.headers.origin &&
      req.headers.origin !== (origin ?? "http://" + req.headers.host)
    )
      return res.code(403).send();
  });
}
export function dashboardTabs(app: FastifyInstance, peerOrigin?: string) {
  const script = readFileSync(
    new URL("../web/dashboard-tabs.js", import.meta.url),
  );
  app.get("/dashboard-tabs.js", async (_, res) =>
    res.type("text/javascript").send(script),
  );
  if (peerOrigin)
    app.get("/tab-presence", async (_, res) =>
      res
        .header(
          "Content-Security-Policy",
          "default-src 'none'; script-src 'self'; frame-ancestors " +
            new URL(peerOrigin).origin +
            "; base-uri 'none'",
        )
        .type("text/html")
        .send('<!doctype html><script src="/dashboard-tabs.js"></script>'),
    );
}
export type Role = "judge" | "operator";
export type Grant = { role: Role; until: number; parent?: string };
function internal(req: FastifyRequest, port = 3000) {
  return (
    req.raw.socket.remoteAddress === "127.0.0.1" &&
    req.headers["x-forwarded-for"] === undefined &&
    !req.headers.origin &&
    req.headers.host === "127.0.0.1:" + port
  );
}
declare module "fastify" {
  interface FastifyRequest {
    deskRole?: Role;
  }
}
const judgeRoutes = new Set([
  "/desk",
  "/desk/logout",
  "/desk/action",
  "/desk/link",
  "/desk/analytics",
  "/desk/open-analytics",
  "/desk/open-desk",
  "/desk/session",
]);
export function authorize(
  app: FastifyInstance,
  secret: string,
  secure: boolean,
  judgeHash?: string,
  handoff?:
    | { analyticsOrigin: string }
    | {
        deskOrigin?: string;
        redeem: (code: string) => Promise<Grant | undefined>;
        active: (parent: string) => Promise<boolean>;
      },
  publicJudge = false,
) {
  if (secret.length < 32)
    throw Error(
      "Use a randomly generated DESK_SECRET of at least 32 characters",
    );
  const expected = digest(secret);
  if (
    judgeHash &&
    (!/^[a-f0-9]{64}$/.test(judgeHash) ||
      judgeHash === expected.toString("hex"))
  )
    throw Error("Invalid or reused judge credential");
  const judge = judgeHash ? Buffer.from(judgeHash, "hex") : undefined;
  const sessions = new Map<string, Grant>();
  app.register(cookie);
  app.addHook("onRequest", async (req, res) => {
    const path = req.routeOptions.url ?? "";
    if (
      path === "/desk/login" ||
      (path === "/desk/session/desk" &&
        handoff &&
        "analyticsOrigin" in handoff) ||
      (path === "/desk/session/analytics" && handoff && "redeem" in handoff) ||
      !(path === "/desk" || path.startsWith("/desk/"))
    )
      return;
    const id = req.cookies?.desk;
    const session = id && sessions.get(id);
    if (!session || session.until <= Date.now())
      return res.code(401).send({ error: "Sign in required" });
    if (
      path !== "/desk/logout" &&
      session.parent &&
      handoff &&
      "redeem" in handoff
    ) {
      let active = false;
      try {
        active = await handoff.active(session.parent);
      } catch {
        return res.code(503).send();
      }
      if (!active || !sessions.has(id)) {
        sessions.delete(id);
        return res.code(401).send({ error: "Sign in required" });
      }
    }
    if (session.role === "judge" && !judgeRoutes.has(path))
      return res.code(403).send({ error: "Operator required" });
    req.deskRole = session.role;
  });
  function registerTickets(origin: string, destination: "analytics" | "desk") {
    const target = new URL(origin);
    if (target.protocol !== "https:" || target.origin !== origin)
      throw Error("Invalid dashboard origin");
    const tickets = new Map<string, { session: string; expires: number }>();
    app.get("/desk/open-" + destination, async (req, res) => {
      if (req.headers["sec-fetch-site"] !== "same-origin")
        return res.code(403).send();
      const session = req.cookies.desk!;
      for (const [token, entry] of tickets)
        if (entry.expires <= Date.now() || entry.session === session)
          tickets.delete(token);
      const code = randomBytes(32).toString("base64url");
      tickets.set(code, { session, expires: Date.now() + 30000 });
      return res.redirect(
        target.origin +
          (destination === "analytics" ? "/#desk=" : "/#analytics=") +
          code,
        303,
      );
    });
    app.post("/internal/redeem-" + destination, async (req, res) => {
      // Only accept direct calls from the colocated analytics process. Caddy always adds forwarded headers.
      if (!internal(req, destination === "analytics" ? 3000 : 3002))
        return res.code(404).send();
      const code = (req.body as { code?: unknown })?.code;
      const entry = typeof code === "string" ? tickets.get(code) : undefined;
      if (typeof code === "string") tickets.delete(code);
      const grant = entry && sessions.get(entry.session);
      if (
        !entry ||
        entry.expires <= Date.now() ||
        !grant ||
        grant.until <= Date.now()
      )
        return res.code(401).send();
      if (destination === "desk") return grant;
      return { ...grant, parent: digest(entry.session).toString("hex") };
    });
  }
  if (handoff && "analyticsOrigin" in handoff) {
    registerTickets(handoff.analyticsOrigin, "analytics");
    app.post("/desk/session/desk", async (req, res) => {
      const code = (req.body as { code?: unknown })?.code;
      if (typeof code !== "string" || !/^[a-zA-Z0-9_-]{43}$/.test(code))
        return res.code(401).send();
      const response = await fetch(
        "http://127.0.0.1:3002/internal/redeem-desk",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ code }),
          redirect: "error",
          signal: AbortSignal.timeout(3000),
        },
      );
      if (!response.ok) return res.code(401).send();
      const grant = (await response.json()) as Grant;
      if (
        (grant.role !== "operator" && grant.role !== "judge") ||
        (grant.role === "judge" && !judge && !publicJudge) ||
        !Number.isFinite(grant.until) ||
        grant.until <= Date.now()
      )
        return res.code(401).send();
      // Keep the original desk session alive when returning from linked analytics.
      const id = req.cookies.desk;
      const current = id && sessions.get(id);
      if (grant.parent && (!id || digest(id).toString("hex") !== grant.parent))
        return res.code(401).send();
      if (current && current.until > Date.now() && current.role === grant.role)
        return { ok: true };
      if (grant.parent) return res.code(401).send();
      return signIn(req, res, grant);
    });
    app.post("/internal/analytics-active", async (req, res) => {
      if (!internal(req)) return res.code(404).send();
      const parent = (req.body as { parent?: unknown })?.parent;
      for (const [id, session] of sessions) {
        if (session.until > Date.now() && digest(id).toString("hex") === parent)
          return res.code(204).send();
      }
      return res.code(401).send();
    });
  }
  app.post("/desk/login", async (req, res) => {
    const body = req.body as { publicJudge?: unknown; password?: unknown };
    if (body?.publicJudge === true) {
      if (!publicJudge || Object.keys(body).length !== 1)
        return res.code(401).send({ error: "Judge sign-in unavailable" });
      return signIn(req, res, {
        role: "judge",
        until: Date.now() + 8 * 3600000,
      });
    }
    const value = body?.password;
    const hash = typeof value === "string" ? digest(value) : undefined;
    const role: Role | undefined =
      hash && timingSafeEqual(hash, expected)
        ? "operator"
        : hash && judge && timingSafeEqual(hash, judge)
          ? "judge"
          : undefined;
    if (!role) return res.code(401).send({ error: "Sign in failed" });
    return signIn(req, res, { role, until: Date.now() + 8 * 3600000 });
  });
  if (handoff && "redeem" in handoff) {
    if (handoff.deskOrigin) registerTickets(handoff.deskOrigin, "desk");
    app.post("/desk/session/analytics", async (req, res) => {
      const code = (req.body as { code?: unknown })?.code;
      if (typeof code !== "string" || !/^[a-zA-Z0-9_-]{43}$/.test(code))
        return res.code(401).send();
      const grant = await handoff.redeem(code);
      if (!grant || grant.until <= Date.now()) return res.code(401).send();
      return signIn(req, res, grant);
    });
  }
  function signIn(
    req: FastifyRequest,
    res: FastifyReply,
    { role, until, parent }: Grant,
  ) {
    for (const [id, { until }] of sessions)
      if (until <= Date.now()) sessions.delete(id);
    if (req.cookies.desk) sessions.delete(req.cookies.desk);
    if (sessions.size >= 100) return res.code(429).send();
    const id = randomBytes(32).toString("base64url");
    sessions.set(id, { role, until, parent });
    res.setCookie("desk", id, {
      path: "/desk",
      sameSite: "strict",
      httpOnly: true,
      secure,
      maxAge: Math.max(1, Math.ceil((until - Date.now()) / 1000)),
    });
    return { ok: true };
  }
  app.post("/desk/logout", async (req, res) => {
    sessions.delete(req.cookies.desk!);
    res.clearCookie("desk", {
      path: "/desk",
      secure,
      sameSite: "strict",
      httpOnly: true,
    });
    return { ok: true };
  });
  return () => sessions.clear();
}
