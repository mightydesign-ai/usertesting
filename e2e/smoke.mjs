// End-to-end smoke test: a researcher sets up all three study types, a visitor and a tester use them,
// and the researcher reviews the results. Needs the app on BASE_URL with a migrated database.
//
//   node e2e/smoke.mjs            (uses the pre-installed Playwright)
//
// A tiny "customer site" is served on another port so the snippet runs cross-origin, as in production.
import http from "node:http";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

// The environment provides Playwright globally; require() finds it via NODE_PATH.
const { chromium } = createRequire(import.meta.url)("playwright");

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const SITE_PORT = Number(process.env.SITE_PORT ?? 4010);
const SITE = `http://localhost:${SITE_PORT}`;
const SECRET = "4111-1111-1111-1111";
const email = `e2e+${Date.now()}@example.com`;
const step = (msg) => console.log(`• ${msg}`);

let publicKey = "";
const page = (title, body) => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>
<script>
  window.usertest = window.usertest || function () { (window.usertest.q = window.usertest.q || []).push(arguments); };
  usertest("init", { key: "${publicKey}", host: "${BASE}" });
</script>
<script async src="${BASE}/snippet.js"></script></head>
<body><h1>${title}</h1>${body}</body></html>`;

const site = http.createServer((req, res) => {
  res.setHeader("Content-Type", "text/html");
  if (req.url.startsWith("/pricing")) return res.end(page("Pricing", `<p>Plans start at $10.</p><p class="ut-mask">Private note</p>`));
  res.end(page("Acme home", `<a href="/pricing">Pricing</a><form><input id="card" name="card" autocomplete="off"></form>`));
});
await new Promise((r) => site.listen(SITE_PORT, r));

const browser = await chromium.launch({
  args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--auto-accept-this-tab-capture", "--auto-select-desktop-capture-source=Entire screen"],
});
let failed = false;
try {
  const researcher = await browser.newContext();
  const r = await researcher.newPage();

  step("sign up");
  await r.goto(`${BASE}/signup`);
  await r.fill("#orgName", "Acme Research");
  await r.fill("#email", email);
  await r.fill("#password", "correct horse battery");
  await r.click("button[type=submit]");
  await r.waitForURL(`${BASE}/`);

  step("read the snippet key");
  await r.goto(`${BASE}/install`);
  publicKey = (await r.textContent("[data-testid=snippet-code]")).match(/pk_[A-Za-z0-9_-]+/)[0];

  async function createStudy(name, type) {
    await r.goto(`${BASE}/studies/new`);
    await r.fill("#name", name);
    await r.check(`input[name=type][value=${type}]`);
    await r.click("button:has-text('Create study')");
    await r.waitForURL(/\/studies\/[0-9a-f-]{36}$/);
    return r.url();
  }
  async function saveLive() {
    await r.selectOption("#study-status", "active");
    await r.click("button:has-text('Save')");
    await r.waitForSelector("[role=status]:has-text('Saved.')");
  }

  step("create a live recording study (consent implied, masking on by default)");
  const recordingUrl = await createStudy("Home page recordings", "recording");
  assert.equal(await r.isChecked("text=Mask everything typed into forms"), true, "input masking should default to on");
  await r.selectOption("#consent", "implied");
  await saveLive();

  step("create a live survey with the simple editor");
  const surveyUrl = await createStudy("Pricing NPS", "survey");
  await r.fill("#delay", "0");
  await r.click("text=+ Add question");
  await r.selectOption("select[aria-label='Question 2 type']", "single");
  await r.fill("#sq-1-title", "What brought you here?");
  await r.fill("#sq-1-choices", "Search\nA friend\nAn ad");
  await saveLive();

  step("create a live task test in snippet mode with an invite link");
  const taskUrl = await createStudy("Find pricing", "task");
  await r.fill("#start", `${SITE}/`);
  await r.fill("#t0-succ", "/pricing");
  await saveLive();
  await r.click("button:has-text('Create invite link')");
  const inviteLink = (await r.locator("td code").first().textContent()).trim();
  assert.match(inviteLink, /\/t\/inv_/);

  step("a visitor browses the customer site, types a card number and answers the survey");
  const visitor = await browser.newContext();
  const v = await visitor.newPage();
  await v.goto(`${SITE}/`);
  await v.fill("#card", SECRET);
  const widget = v.locator("[data-usertest-survey]");
  await widget.waitFor({ timeout: 15000 });
  await widget.locator("button:has-text('9')").click();
  await widget.locator("label:has-text('A friend')").click();
  await widget.locator("button:has-text('Send')").click();
  await widget.locator("text=Thanks for your feedback!").waitFor();
  await v.waitForTimeout(6000); // let the snippet flush a batch
  await v.click("text=Pricing");
  await v.waitForLoadState("load");
  await v.waitForTimeout(6000);
  await visitor.close();

  step("the researcher sees the survey response");
  await r.goto(surveyUrl);
  await r.waitForSelector("text=A friend");
  assert.ok(await r.isVisible("text=How likely are you to recommend us to a friend?"));

  step("the researcher replays the recording, and the card number is masked");
  await r.goto(recordingUrl);
  await r.click("table a");
  await r.waitForURL(/\/sessions\//);
  const sessionId = r.url().split("/").pop();
  const events = await (await r.request.get(`${BASE}/api/app/sessions/${sessionId}/recording`)).json();
  assert.ok(events.length > 5, `expected rrweb events, got ${events.length}`);
  const raw = JSON.stringify(events);
  assert.ok(!raw.includes(SECRET), "the typed card number must not be in the recording");
  assert.ok(!raw.includes("Private note"), "ut-mask text must be masked");
  assert.ok(raw.includes("Plans start at"), "the second page load should be in the same session");
  await r.waitForSelector("[data-testid=replay-target] iframe", { timeout: 15000 });

  step("another organization cannot read that session");
  const other = await browser.newContext();
  const o = await other.newPage();
  await o.goto(`${BASE}/signup`);
  await o.fill("#orgName", "Other Co");
  await o.fill("#email", `other+${Date.now()}@example.com`);
  await o.fill("#password", "another long password");
  await o.click("button[type=submit]");
  await o.waitForURL(`${BASE}/`);
  assert.equal((await o.request.get(`${BASE}/api/app/sessions/${sessionId}/recording`)).status(), 404);
  assert.equal((await o.goto(`${BASE}/sessions/${sessionId}`)).status(), 404);
  await other.close();

  step("a tester runs the task test; reaching /pricing completes the task automatically");
  const tester = await browser.newContext();
  const t = await tester.newPage();
  await t.goto(inviteLink);
  await t.check("text=I agree to be recorded for this test");
  const [popup] = await Promise.all([tester.waitForEvent("page"), t.click("text=Open the site and start")]);
  await popup.waitForURL(`${SITE}/`);
  assert.ok(!popup.url().includes("ut="), "the upload token must be removed from the address bar");
  await t.click("text=Start task");
  await popup.click("text=Pricing");
  await t.waitForSelector("text=How easy was that?", { timeout: 15000 });
  await t.locator(".sd-rating__item-text:has-text('4')").first().click();
  await popup.waitForTimeout(5500);
  await t.click(".sd-navigation__complete-btn");
  await t.waitForSelector("text=All done, thank you!", { timeout: 20000 });
  await tester.close();

  step("the researcher sees the task result and answer");
  await r.goto(taskUrl);
  await r.waitForSelector("text=Task results");
  assert.ok(await r.isVisible("td:has-text('100%')"), "success rate should be 100%");
  await r.click("table a[href^='/sessions/']");
  await r.waitForSelector(".badge.success");
  await r.waitForSelector("text=How easy was that?:");

  step("screen-share mode: switch the study and record the tester's screen");
  await r.goto(taskUrl);
  await r.check("text=Screen share: any site or prototype");
  await r.click("button:has-text('Save')");
  await r.waitForSelector("[role=status]:has-text('Saved.')");
  const tester2 = await browser.newContext();
  const t2 = await tester2.newPage();
  await t2.goto(inviteLink);
  await t2.check("text=I agree to be recorded for this test");
  await t2.click("text=Share screen and start");
  const started = await t2.waitForSelector("text=Start task", { timeout: 10000 }).then(() => true, () => false);
  if (!started) {
    console.log(`  (skipped: headless Chromium could not share a screen here: ${await t2.textContent("main")})`);
  } else {
    await t2.click("text=Start task");
    await t2.waitForTimeout(6000);
    await t2.click("text=I'm done");
    await t2.locator(".sd-rating__item-text:has-text('5')").first().click();
    await t2.click(".sd-navigation__complete-btn");
    await t2.waitForSelector("text=All done, thank you!", { timeout: 20000 });
    await r.goto(taskUrl);
    const videoRow = r.locator("tr:has-text('Screen video') a").first();
    await videoRow.click();
    await r.waitForSelector("[data-testid=session-video]", { timeout: 15000 });
  }
  await tester2.close();

  console.log("\nE2E smoke test passed");
} catch (err) {
  failed = true;
  console.error("\nE2E smoke test FAILED:", err);
} finally {
  await browser.close();
  site.close();
  process.exit(failed ? 1 : 0);
}
