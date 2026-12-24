import type { FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import limit from "@fastify/rate-limit";
import { randomBytes, timingSafeEqual, createHash } from "node:crypto";

function digest(value: string) {
  return createHash("sha256").update(value).digest();
}
export function protect(app: FastifyInstance, origin?: string) {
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
        "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'",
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
    if (
      req.headers.origin &&
      req.headers.origin !== (origin ?? "http://" + req.headers.host)
    )
      return res.code(403).send();
  });
}
type Role = "judge" | "operator";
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
]);
export function authorize(
  app: FastifyInstance,
  secret: string,
  secure: boolean,
  judgeHash?: string,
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
  const sessions = new Map<string, { role: Role; until: number }>();
  app.register(cookie);
  app.addHook("onRequest", async (req, res) => {
    const path = req.routeOptions.url ?? "";
    if (
      path === "/desk/login" ||
      !(path === "/desk" || path.startsWith("/desk/"))
    )
      return;
    const id = req.cookies?.desk;
    const session = id && sessions.get(id);
    if (!session || session.until <= Date.now())
      return res.code(401).send({ error: "Sign in required" });
    if (session.role === "judge" && !judgeRoutes.has(path))
      return res.code(403).send({ error: "Operator required" });
    req.deskRole = session.role;
  });
  app.post("/desk/login", async (req, res) => {
    const value = (req.body as { password?: unknown })?.password;
    const hash = typeof value === "string" ? digest(value) : undefined;
    const role =
      hash && timingSafeEqual(hash, expected)
        ? "operator"
        : hash && judge && timingSafeEqual(hash, judge)
          ? "judge"
          : undefined;
    if (!role) return res.code(401).send({ error: "Sign in failed" });
    for (const [id, { until }] of sessions)
      if (until <= Date.now()) sessions.delete(id);
    if (req.cookies.desk) sessions.delete(req.cookies.desk);
    if (sessions.size >= 100) return res.code(429).send();
    const id = randomBytes(32).toString("base64url");
    sessions.set(id, { role, until: Date.now() + 8 * 3600000 });
    res.setCookie("desk", id, {
      path: "/desk",
      sameSite: "strict",
      httpOnly: true,
      secure,
      maxAge: 28800,
    });
    return { ok: true };
  });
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
