import { chromium } from "playwright";
import { createHash, randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import type { Pool } from "pg";
import { buildApp } from "../src/app.ts";

// Called exclusively from the disposable cluster test, with a fake carrier.
export async function checkResetUI(
  db: Pool,
  password: string,
  token: string,
  demoKey: string,
) {
  const judge = randomUUID();
  let attempts = 0;
  const app = buildApp({
    db,
    demoKey,
    deskSecret: password,
    judgeHash: createHash("sha256").update(judge).digest("hex"),
    enabled: false,
    send: async (req) => {
      if (req.method === "POST") {
        attempts++;
        await new Promise((r) => setTimeout(r, 750));
        return Response.json({ api_key: "rotation" + attempts });
      }
      if (!req.headers.get("authorization")?.includes("rotation"))
        return Response.json({ data: [] });
      return Response.json({
        data: Array.from({ length: attempts === 1 ? 1 : 2000 }, (_, i) => ({
          awb: "Test" + i,
          ndr_id: "UI" + i,
          reason_code: "CUSTOMER_NOT_REACHABLE",
          customer: {},
          address: { city: "Delhi" },
        })),
      });
    },
  });
  const origin = await app.listen({ host: "127.0.0.1", port: 0 });
  const prev = process.env.PORT;
  process.env.PORT = new URL(origin).port;
  const browser = await chromium.launch({ channel: process.env.RESET_BROWSER });
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    page.setDefaultTimeout(8000);
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.name));
    await page.goto(origin);
    const login = async (secret: string) => {
      await page.fill("#password", secret);
      await page.click("#passwordLogin");
      await page.waitForSelector(".shipment");
    };
    await login(judge);
    assert.equal(await page.locator("#resetBtn").count(), 0);
    assert.equal(
      (await page.request.get(origin + "/desk/reset.js")).status(),
      403,
    );
    await page.click("#logout");
    await page.waitForSelector("#login");
    await login(password);
    const preview = async () => {
      await page.click("#resetBtn");
      await page.fill("#resetToken", token);
      await page.click("#resetSubmit");
      await page.waitForSelector("#resetReview");
      assert.equal(await page.inputValue("#resetScope"), "demo");
      assert.ok(await page.isDisabled("#resetSubmit"));
    };
    await preview();
    await page.fill("#resetConfirm", "RESET DEMO");
    await page.selectOption("#resetScope", "all");
    assert.equal(await page.inputValue("#resetConfirm"), "");
    await page.fill("#resetConfirm", "RESET DEMO");
    assert.ok(await page.isDisabled("#resetSubmit"));
    assert.ok(
      await page.evaluate(() => {
        const d = document.querySelector("dialog[open]")!;
        return d.scrollWidth <= d.clientWidth;
      }),
    );
    await page.click("#resetCancel");
    assert.equal(attempts, 0);
    for (const scope of ["demo", "all"]) {
      await preview();
      await page.selectOption("#resetScope", scope);
      await page.fill("#resetConfirm", "RESET " + scope.toUpperCase());
      await page.click("#resetSubmit");
      await page.waitForSelector(".resetSpinner");
      await page.keyboard.press("Escape");
      assert.ok(await page.isVisible(".resetSpinner"));
      assert.ok(!(await page.isVisible("#resetSubmit")));
      if (scope === "demo") {
        await page.waitForSelector("#resetError:not(:empty)");
        assert.ok(!(await page.isVisible(".resetSpinner")));
        assert.equal(await page.inputValue("#resetToken"), "");
        await page.click("#resetCancel");
        await page.setViewportSize({ width: 1280, height: 800 });
      } else {
        await page.waitForSelector("#resetMessage:not([hidden])");
        assert.ok(!(await page.isVisible(".resetSpinner")));
        assert.ok(await page.isVisible("#login"));
        assert.equal((await page.request.get(origin + "/desk")).status(), 401);
      }
    }
    assert.equal(attempts, 2);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await app.close();
    if (prev === undefined) delete process.env.PORT;
    else process.env.PORT = prev;
  }
}
