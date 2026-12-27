import Fastify from "fastify";
import { readFileSync } from "node:fs";
import type { Store } from "./store.ts";
import { dashboardTabs, protect, authorize, type Grant } from "./security.ts";
import { createAnalytics } from "./analytics.ts";

// Frozen offline runs. See docs/final-evaluation.md for first-run provenance.
const evaluation = {
  revision: "c90789d",
  sample: { passed: 300, total: 300, groups: 130 },
  languages: [
    { code: "en", passed: 94, total: 94 },
    { code: "hinglish", passed: 88, total: 88 },
    { code: "hi", passed: 69, total: 69 },
    { code: "ta", passed: 49, total: 49 },
  ],
  initial: { passed: 34, total: 40 },
  followUp: { passed: 10, total: 12 },
  regression: { passed: 52, total: 52 },
};

export function buildAnalytics(opts: {
  store: Store;
  deskSecret: string;
  judgeHash?: string;
  publicJudge?: boolean;
  origin?: string;
  deskOrigin?: string;
  active?: (parent: string) => Promise<boolean>;
  redeem?: (code: string) => Promise<Grant | undefined>;
  resolveTenant: () => Promise<string>;
}) {
  const app = Fastify({ trustProxy: "127.0.0.1", bodyLimit: 4096 });
  protect(app, opts.origin, opts.deskOrigin);
  dashboardTabs(app, opts.deskOrigin);
  if (opts.redeem && !opts.active)
    throw Error("Missing desk session validator");
  authorize(
    app,
    opts.deskSecret,
    !!opts.origin,
    opts.judgeHash,
    opts.redeem && opts.active
      ? {
          redeem: opts.redeem,
          active: opts.active,
          deskOrigin: opts.deskOrigin,
        }
      : undefined,
    opts.publicJudge,
  );
  const metrics = createAnalytics(opts.store);
  for (const [ext, type] of [
    ["html", "text/html"],
    ["css", "text/css"],
    ["js", "text/javascript"],
  ]) {
    const content = readFileSync(
      new URL("../web/analytics." + ext, import.meta.url),
      "utf8",
    );
    const body =
      ext === "js"
        ? "const deskOrigin = " +
          JSON.stringify(
            opts.deskOrigin ? new URL(opts.deskOrigin).origin : null,
          ) +
          ";\n" +
          content
        : ext === "html" && opts.publicJudge
          ? content.replace('id="judgeAccess" hidden', 'id="judgeAccess"')
          : content;
    app.get(ext === "html" ? "/" : "/analytics." + ext, async (_, res) =>
      res.type(type + "; charset=utf-8").send(body),
    );
  }
  app.get("/desk/session", async (_, res) => res.code(204).send());
  app.get("/health", async () => ({ ok: true }));
  app.get("/desk/analytics", async (req, res) => {
    if (Object.keys(req.query as object).length)
      return res.code(400).send({ error: "Parameters are unsupported" });
    try {
      const tenant = await opts.resolveTenant();
      if (!tenant) throw Error();
      const aggregate = await metrics(tenant);
      if (tenant !== (await opts.resolveTenant())) throw Error();
      return { ...aggregate, evaluation };
    } catch {
      return res.code(503).send({ error: "Analytics temporarily unavailable" });
    }
  });
  return app;
}
