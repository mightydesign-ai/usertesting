// End-to-end smoke test: a researcher sets up all three study types, a visitor and a tester use them,
// and the researcher reviews the results. Needs the app on BASE_URL with a migrated database.
//
//   node e2e/smoke.mjs            (uses the pre-installed Playwright)
//
// A tiny "customer site" is served on another port so the snippet runs cross-origin, as in production.
import http from "node:http";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import pg from "pg";

// The environment provides Playwright globally; require() finds it via NODE_PATH.
const { chromium } = createRequire(import.meta.url)("playwright");

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const SITE_PORT = Number(process.env.SITE_PORT ?? 4010);
const SITE = `http://localhost:${SITE_PORT}`;
const SECRET = "4111-1111-1111-1111";
const email = `e2e+${Date.now()}@example.com`;
const step = (msg) => console.log(`• ${msg}`);
// The retention sweep endpoint needs CRON_SECRET; the app under test must be started with the same value.
const CRON_SECRET = process.env.CRON_SECRET ?? "";
// With MAIL_DRIVER=file the app writes each email to MAIL_DIR, and these steps read the links from there.
const MAIL_DIR = process.env.MAIL_DRIVER === "file" ? path.resolve("apps/web", process.env.MAIL_DIR ?? "./data/mail") : null;
async function waitForMail(to, pattern) {
  for (let i = 0; i < 50; i++) {
    const files = existsSync(MAIL_DIR) ? readdirSync(MAIL_DIR).sort().reverse() : [];
    for (const f of files) {
      const m = JSON.parse(readFileSync(path.join(MAIL_DIR, f), "utf8"));
      const link = m.to === to && m.text.match(pattern);
      if (link) return link[0];
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`no email to ${to} matching ${pattern}`);
}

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

  step("each session shows when it will be deleted automatically");
  await r.goto(`${BASE}/sessions/${sessionId}`);
  await r.waitForSelector("text=deleted automatically on");

  step("an owner shortens the retention period in settings");
  await r.goto(`${BASE}/settings`);
  await r.selectOption("#retentionDays", "30");
  await r.click("button:has-text('Save')");
  await r.waitForSelector("[role=status]:has-text('kept for 30 days')");

  if (CRON_SECRET && process.env.DATABASE_URL) {
    step("the retention sweep deletes a recording older than the period, files included");
    const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    const { rows } = await db.query("SELECT org_id FROM sessions WHERE id = $1", [sessionId]);
    const storageDir = path.resolve("apps/web", process.env.STORAGE_DIR ?? "./data/storage", "orgs", rows[0].org_id, "sessions", sessionId);
    const checkFiles = process.env.STORAGE_DRIVER !== "s3";
    if (checkFiles) assert.ok(existsSync(storageDir), `recording files should exist at ${storageDir}`);
    await db.query("UPDATE sessions SET started_at = now() - interval '31 days' WHERE id = $1", [sessionId]);
    await db.end();
    assert.equal((await r.request.post(`${BASE}/api/internal/retention`)).status(), 404, "the sweep endpoint needs the secret");
    const sweep = await r.request.post(`${BASE}/api/internal/retention`, { headers: { Authorization: `Bearer ${CRON_SECRET}` } });
    assert.equal(sweep.status(), 200);
    assert.ok((await sweep.json()).sessions >= 1, "the sweep should delete the old session");
    assert.equal((await r.request.get(`${BASE}/api/app/sessions/${sessionId}/recording`)).status(), 404);
    if (checkFiles) assert.ok(!existsSync(storageDir), "recording files should be gone");
  } else {
    console.log("  (skipped the retention sweep check: set CRON_SECRET and DATABASE_URL to run it)");
  }

  step("a researcher deletes one tester's session by hand");
  await r.goto(taskUrl);
  await r.click("table a[href^='/sessions/']");
  await r.waitForURL(/\/sessions\//);
  const manualId = r.url().split("/").pop();
  await r.click("summary:has-text('Delete session')");
  await r.click("button:has-text('Delete session permanently')");
  await r.waitForSelector("[role=status]:has-text('Session deleted.')");
  assert.equal((await r.request.get(`${BASE}/api/app/sessions/${manualId}/recording`)).status(), 404);

  step("an owner deletes a whole study");
  await r.goto(surveyUrl);
  await r.click("summary:has-text('Delete study')");
  await r.click("button:has-text('Delete study permanently')");
  await r.waitForSelector("[role=status]:has-text('Study deleted.')");
  assert.ok(!(await r.isVisible("text=Pricing NPS")), "the deleted study should be gone from the list");
  assert.equal((await r.goto(surveyUrl)).status(), 404);

  if (MAIL_DIR) {
    step("an owner invites a teammate by email, who joins with a new password");
    const mate = `mate+${Date.now()}@example.com`;
    await r.goto(`${BASE}/settings`);
    await r.fill("input[aria-label=\"Teammate's email\"]", mate);
    await r.click("button:has-text('Send invitation')");
    await r.waitForSelector(`[role=status]:has-text('Invitation sent to ${mate}')`);
    await r.reload();
    await r.waitForSelector(`li:has-text('${mate}')`);
    const joinLink = await waitForMail(mate, /http\S+\/join\/[A-Za-z0-9_-]+/);
    const mateCtx = await browser.newContext();
    const m = await mateCtx.newPage();
    await m.goto(joinLink);
    await m.fill("#password", "teammate first password");
    await m.click("button:has-text('Join Acme Research')");
    await m.waitForURL(`${BASE}/`);
    await m.goto(`${BASE}/settings`);
    await m.waitForSelector("text=Only an organization owner can change this.");
    assert.ok(!(await m.isVisible("text=Invite a teammate")), "members can't invite");
    assert.equal((await m.goto(joinLink)).status(), 200);
    await m.waitForSelector("text=This invitation has expired");
    await r.goto(`${BASE}/settings`);
    assert.equal(await r.locator("[data-testid=member-row]").count(), 2);

    step("the teammate resets a forgotten password, which signs out their other browser");
    const resetCtx = await browser.newContext();
    const rp = await resetCtx.newPage();
    await rp.goto(`${BASE}/login`);
    await rp.click("text=Forgot your password?");
    await rp.waitForURL(/\/forgot$/);
    await rp.waitForLoadState("networkidle"); // let the form hydrate before submitting
    await rp.fill("#email", mate);
    await rp.click("button:has-text('Send reset link')");
    await rp.waitForSelector("[role=status]:has-text('If that email has an account')");
    const resetLink = await waitForMail(mate, /http\S+\/reset\/[A-Za-z0-9_-]+/);
    await rp.goto(resetLink);
    await rp.fill("#password", "teammate second password");
    await rp.click("button:has-text('Save password and sign in')");
    await rp.waitForURL(`${BASE}/`);
    await m.goto(`${BASE}/`);
    await m.waitForURL(/\/login/);
    await m.fill("#email", mate);
    await m.fill("#password", "teammate first password");
    await m.click("button[type=submit]");
    await m.waitForSelector("[role=alert]:has-text('incorrect')");
    assert.equal((await rp.goto(resetLink)).status(), 200);
    await rp.waitForSelector("text=This link has expired");
    await resetCtx.close();

    step("the owner removes the teammate, who loses access at once");
    await m.fill("#email", mate);
    await m.fill("#password", "teammate second password");
    await m.click("button[type=submit]");
    await m.waitForURL(`${BASE}/`);
    await r.goto(`${BASE}/settings`);
    await r.locator(`[data-testid=member-row]:has-text('${mate}') button:has-text('Remove')`).click();
    await r.waitForFunction(() => document.querySelectorAll("[data-testid=member-row]").length === 1);
    await m.goto(`${BASE}/`);
    await m.waitForURL(/\/login/);
    await mateCtx.close();

    step("an existing user joins a second organization and switches between them");
    const org3 = await browser.newContext();
    const p3 = await org3.newPage();
    await p3.goto(`${BASE}/signup`);
    await p3.fill("#orgName", "Beta Labs");
    await p3.fill("#email", `beta+${Date.now()}@example.com`);
    await p3.fill("#password", "beta labs password");
    await p3.click("button[type=submit]");
    await p3.waitForURL(`${BASE}/`);
    await p3.goto(`${BASE}/settings`);
    await p3.fill("input[aria-label=\"Teammate's email\"]", email);
    await p3.click("button:has-text('Send invitation')");
    await p3.waitForSelector("[role=status]:has-text('Invitation sent')");
    await org3.close();
    await r.goto(await waitForMail(email, /http\S+\/join\/[A-Za-z0-9_-]+/));
    assert.ok(!(await r.isVisible("#password")), "a signed-in invitee joins without a password");
    await r.click("button:has-text('Join Beta Labs')");
    await r.waitForURL(`${BASE}/`);
    assert.equal((await r.locator("select[aria-label=Organization] option:checked").textContent()).trim(), "Beta Labs");
    await r.selectOption("select[aria-label=Organization]", { label: "Acme Research" });
    await r.click("button:has-text('Switch')");
    await r.waitForSelector("text=Find pricing");

    step("a researcher emails testers their own invite links");
    await r.goto(taskUrl);
    await r.fill("#tester-emails", "tester1@example.com, tester2@example.com");
    await r.click("button:has-text('Send invitations')");
    await r.waitForSelector("[role=status]:has-text('Sent 2 invitations')");
    const testerLink = await waitForMail("tester1@example.com", /http\S+\/t\/inv_[A-Za-z0-9_-]+/);
    await r.reload();
    await r.waitForSelector("td:has-text('Emailed t•••@example.com')");
    assert.ok(!(await r.content()).includes("tester1@example.com"), "the full tester address isn't stored with the invite");
    const tp = await (await browser.newContext()).newPage();
    await tp.goto(testerLink);
    await tp.waitForSelector("text=I agree to be recorded for this test");
  } else {
    console.log("  (skipped team and email steps: set MAIL_DRIVER=file to run them)");
  }

  step("repeated failed logins for one email are rate limited");
  const attacker = await browser.newContext();
  const a = await attacker.newPage();
  await a.goto(`${BASE}/login`);
  const target = `nobody+${Date.now()}@example.com`;
  let limited = false;
  for (let i = 0; i < 15 && !limited; i++) {
    await a.fill("#email", target);
    await a.fill("#password", "wrong password");
    await Promise.all([a.waitForResponse((res) => res.request().method() === "POST"), a.click("button[type=submit]")]);
    await a.waitForFunction(() => !document.querySelector("button[type=submit]")?.disabled);
    limited = (await a.textContent("[role=alert]"))?.includes("Too many attempts") ?? false;
  }
  assert.ok(limited, "login should be rate limited after 10 failures");
  await attacker.close();

  console.log("\nE2E smoke test passed");
} catch (err) {
  failed = true;
  console.error("\nE2E smoke test FAILED:", err);
} finally {
  await browser.close();
  site.close();
  process.exit(failed ? 1 : 0);
}
