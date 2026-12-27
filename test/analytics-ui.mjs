import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";
import { buildAnalytics } from "../src/analytics-app.ts";
import { Store } from "../src/store.ts";

const marker = "private-fixture";
const store = new Store();
const tenant = store.fingerprint("demo");
let currentTenant = tenant;
const operator = randomUUID();
const judge = randomUUID();
const app = buildAnalytics({
  store,
  deskSecret: operator,
  judgeHash: createHash("sha256").update(judge).digest("hex"),
  resolveTenant: async () => currentTenant,
});

// Each ten demo NDRs include three interventions on two unique AWBs.
// The extra grader record must never contribute to a demo aggregate.
async function seed() {
  const created = Date.now() - 3600000;
  const reasons = [
    "CUSTOMER_NOT_REACHABLE",
    "ADDRESS_ISSUE",
    "COD_NOT_READY",
    "CUSTOMER_REFUSED",
    "FUTURE_DELIVERY_REQUESTED",
  ];
  for (let i = 0; i <= 2000; i++) {
    const row = i % 10;
    const outcome = ["reattempt", "address", "payment-mode", "rto", "archived"][
      row
    ];
    const history = [{ at: created, role: "agent", text: marker }];
    if (row < 4)
      history.push({ at: created + 60000, role: "customer", text: marker });
    await store.start({
      id: randomUUID(),
      tenant: i === 2000 ? store.fingerprint("grader") : tenant,
      version: 0,
      key: marker,
      ndr: marker + i,
      awb: marker + (row === 1 ? i - 1 : i),
      reason: reasons[(i + Math.floor(i / 10)) % 5],
      contact: marker + i,
      brand: marker,
      city: marker,
      locale: ["en", "hi", "hinglish", "ta"][i % 4],
      created,
      history: row === 4 ? [] : history,
      done: Boolean(outcome),
      outcome,
      resolved: row < 4 ? created + 1200000 : undefined,
      stopped: row === 5,
      owner: row === 6,
      reminded: row === 7,
      pending:
        row === 8
          ? { action: "address", body: {}, id: randomUUID(), response: marker }
          : undefined,
    });
  }
}

async function verify(browser, origin, role, password, viewport) {
  const context = await browser.newContext({ viewport });
  const issues = [];
  const writes = [];
  await context.route("**/*", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) {
      issues.push("unexpected third-party request");
      return route.abort();
    }
    if (request.method() !== "GET") writes.push(url.pathname);
    return route.continue();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  page.on("pageerror", (error) => issues.push(error.message));
  const report = origin + "/desk/analytics";
  const visible = (selector) =>
    page.locator(selector).waitFor({ state: "visible" });
  const signIn = async (value) => {
    await page.locator("#password").fill(value);
    const response = page.waitForResponse(origin + "/desk/login");
    await page.locator("#passwordLogin").click();
    return (await response).status();
  };
  const checkLayout = async () => {
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      role + " horizontal overflow",
    );
  };
  try {
    assert.equal((await context.request.get(report)).status(), 401);
    await page.goto(origin);
    await visible("#password");
    await page.locator("#passwordLogin:enabled").waitFor();
    await checkLayout();
    assert.equal(await signIn(randomUUID()), 401);
    await visible("#loginError");
    assert.equal(await page.locator("#dashboard").isVisible(), false);
    const loaded = page.waitForResponse(report);
    assert.equal(await signIn(password), 200);
    const response = await loaded;
    assert.equal(response.status(), 200);
    assert.match(response.headers()["cache-control"], /no-store/);
    assert.doesNotMatch(
      await response.text(),
      /private-fixture|"(?:awb|history|tenant|key|contact|phone|addressLine|ndr|token|id)":/i,
    );
    const data = await response.json();
    assert.equal(data.total, 2000);
    assert.equal(data.interventions, 600);
    assert.equal(data.distinctInterventions, 400);
    assert.equal(data.resolved, 800);
    assert.equal(data.medianMinutes, 20);
    assert.equal(data.evaluation.sample.total, 300);
    await visible("#dashboard");
    await visible("#net");
    await checkLayout();
    const text = await page.locator("#dashboard").innerText();
    assert.match(text, /2,?000/);
    assert.match(text, /600 \/ 2,000/);
    assert.match(text, /30%/);
    assert.match(text, /34 \/ 40/);
    assert.match(text, /10 \/ 12/);
    assert.match(text, /300/);
    assert.doesNotMatch(text, /private-fixture|NaN|Infinity|undefined/);
    const cookie = (await context.cookies(report)).find(
      (c) => c.name === "desk",
    );
    assert.ok(cookie?.httpOnly);
    assert.equal(cookie.sameSite, "Strict");
    if (process.env.ANALYTICS_SCREENSHOTS === "1") {
      await mkdir(".local", { recursive: true });
      await page.screenshot({
        path: ".local/analytics-" + role + ".png",
        fullPage: true,
      });
    }
    await page.locator("#spend").fill("100");
    await page.locator("#delivered").fill("401");
    assert.equal(await page.locator("#net").innerText(), "—");
    await page.locator("#delivered").fill("0");
    assert.match(await page.locator("#unit").innerText(), /No deliveries/);
    await page.locator("#delivered").fill("2");
    await page.locator("#return-cost").fill("175");
    await page.locator("#return-cost").blur();
    assert.match(await page.locator("#net").innerText(), /250/);
    assert.match(await page.locator("#unit").innerText(), /50.*threshold/);
    // A fresh demo generation must clear results from the previous tenant.
    if (role === "operator") currentTenant = store.fingerprint("fresh");
    const refreshed = page.waitForResponse(report);
    await page.locator("#refresh").click();
    assert.equal((await refreshed).status(), 200);
    if (role === "operator") {
      await page
        .locator("#duration")
        .filter({ hasText: "Unavailable" })
        .waitFor();
      assert.equal(await page.locator("#net").innerText(), "—");
      assert.doesNotMatch(
        await page.locator("#metrics").innerText(),
        /2,000|NaN|Infinity/,
      );
    }
    const other = await context.newPage();
    await other.goto(origin);
    await other.locator("#dashboard").waitFor({ state: "visible" });
    await page.locator("#logout").click();
    await other
      .locator("#password")
      .waitFor({ state: "visible", timeout: 8000 });
    assert.equal(await other.locator("#report").textContent(), "");
    await other.close();
    await visible("#password");
    assert.equal(await page.locator("#dashboard").isVisible(), false);
    assert.equal((await context.request.get(report)).status(), 401);
    assert.equal(await page.locator("#report").textContent(), "");
    const stale = await context.request.get(report, {
      headers: { cookie: "desk=" + cookie.value },
    });
    assert.equal(stale.status(), 401);
    assert.deepEqual(writes, ["/desk/login", "/desk/login", "/desk/logout"]);
    assert.deepEqual(issues, []);
    console.log(role + " at " + viewport.width + "px passed");
  } finally {
    await context.close();
  }
}

let browser;
try {
  await seed();
  const origin = await app.listen({ host: "127.0.0.1", port: 0 });
  browser = await chromium.launch({
    channel:
      process.env.BROWSER_CHANNEL ||
      (process.platform === "win32" ? "msedge" : undefined),
  });
  await verify(browser, origin, "judge", judge, { width: 1440, height: 940 });
  await verify(browser, origin, "operator", operator, {
    width: 390,
    height: 844,
  });
} finally {
  await browser?.close();
  await app.close();
}
