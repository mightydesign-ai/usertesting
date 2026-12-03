# Usertest (prototype)

A lightweight user testing app with three kinds of studies:

1. **Session recordings** of real visitors, on any site that installs the snippet.
2. **Unmoderated task tests**: testers get a link, complete tasks and answer questions. They're recorded either through the snippet or by sharing their screen, so any site or prototype works.
3. **Quick surveys and in-app widgets**, targeted by page and audience.

Moderated live sessions (LiveKit) are planned for v2. Native mobile apps are planned for later; the data model is already platform-neutral.

> Status: Phase 2 prototype, one region. See "Not done yet" below before using it for real data.

## Stack

| Part | What | License |
|---|---|---|
| Recording | [rrweb](https://github.com/rrweb-io/rrweb) 2.3.1 (`record` in the snippet, `rrweb-player` in the dashboard) | MIT |
| Screen-share recording | Browser APIs (`getDisplayMedia` + `MediaRecorder`) | – |
| Surveys | Our own simple editor. [SurveyJS Form Library](https://github.com/surveyjs/survey-library) renders surveys in the dashboard preview and the task runner. A small built-in widget renders them on customer sites (SurveyJS's runtime is about 590 KB gzipped, too heavy for a site snippet) | MIT |
| App | Next.js 16 (App Router), React 19, TypeScript | MIT |
| Data | Postgres, plus local disk or any S3-compatible storage for recordings | PostgreSQL / Apache-2.0 (AWS SDK) |

This project is licensed under **AGPL-3.0-only** (see `LICENSE`). The dashboard footer links to the source when `SOURCE_URL` is set, which meets AGPL's "offer the source to network users" requirement.

## Layout

```
apps/web          Next.js app: dashboard, public ingest API (/api/v1), task runner (/t/<invite>)
packages/core     Shared, dependency-free logic: question format, SurveyJS conversion, validation, targeting
packages/snippet  The site snippet (rrweb + survey widget), built to apps/web/public/snippet.js
e2e/smoke.mjs     End-to-end test in a real browser
```

## Run it locally

Needs [Node.js 22](https://nodejs.org) and Postgres 16. The easiest way to get Postgres is [Docker Desktop](https://www.docker.com/products/docker-desktop/) and `docker compose up -d`, which starts one with the settings `.env.example` expects.

```bash
git clone https://github.com/mightydesign-ai/usertesting.git
cd usertesting
npm install
docker compose up -d                      # Postgres on localhost:5432
cp .env.example apps/web/.env.local      # then set AUTH_SECRET to 32+ random characters
DATABASE_URL=postgres://postgres:postgres@localhost:5432/usertest npm run db:migrate
npm run dev                               # http://localhost:3000
```

Emails (invitations, password reset) are printed in the terminal running `npm run dev`, so you can open their links without an email provider.

Sign up, create a study, and follow **Install snippet** to add the snippet to a test page.

## Tests

```bash
npm run typecheck
npm test                    # unit tests (vitest)
npm run build && npm start  # then, in another terminal:
node e2e/smoke.mjs          # needs Playwright with Chromium
```

The end-to-end test signs up, creates all three study types, visits a separate "customer site" that runs the snippet, answers the survey, runs a task test in both capture modes, and checks the following:
- Typed card numbers and `ut-mask` text never reach the server.
- A second page load lands in the same recording.
- Another organization gets 404s for the first one's sessions.
- Task success is detected from the URL.
- Results show up in the dashboard.

## Deploy

- **Free test copy:** Vercel (Montréal) + Supabase (Canada) for the database and file storage. Step by step: [docs/deploy-vercel.md](docs/deploy-vercel.md).
- `GET /api/health` returns 200 when the app can reach its database and 503 when it can't, for uptime monitors.
- Migrations run before each build on Vercel (`apps/web/vercel.json`). An advisory lock lets only one runner apply them at a time.

## How it fits together

- **Organizations pick a region at signup.** Each deployment serves one region (`REGION`). Ingest refuses organizations from other regions, so tester data stays in its region's database and storage. A future global control plane would route signups to the right regional deployment. This prototype runs one region.
- **Snippet:** `GET /api/v1/config?key=pk_…` returns the active recording study and surveys. Recording starts after `usertest("consent")` unless the study is set to implied consent. It honours Do Not Track, masks all form inputs by default, and supports `ut-block`/`ut-mask` classes plus per-study selectors.
- **Uploads:** `POST /api/v1/sessions` returns a short-lived upload token valid for **one session only**. Chunks go to `POST /api/v1/sessions/:id/chunks`. The server numbers chunks itself, gzips DOM events, and caps chunk and session sizes.
- **Task tests, snippet mode:** the runner opens the site with `#ut=<token>`. The snippet removes the token from the address bar, records into that session, and reports page URLs to the runner window so tasks can complete automatically.
- **Task tests, screen mode:** the runner records the shared screen (and optionally the mic) with `MediaRecorder`, uploading 5-second WebM chunks in order.
- **Tenant isolation:** every query that reads tenant data filters by `org_id`. The dashboard re-checks membership on every request.
- **Rate limits:** fixed-window counters in Postgres, shared by every instance in the region. Snippet config, session starts, chunks, answers and task results are limited per visitor IP, per organization or per session; login is limited per IP and per email (hashed), signup per IP. Over the limit, the API answers `429` with `Retry-After`, and the snippet and task runner hold their data and retry. Per-IP limits need `TRUSTED_IP_HEADER` (see `.env.example`). Every limit can be overridden with `RATE_LIMIT_<NAME>`.
- **Teams:** an organization can have several users. Owners invite people by email from **Settings** (the link works once, for 7 days), change roles and remove members; removal takes effect on the next request. Owners manage settings, the team and study deletion; members do everything else. People who belong to several organizations switch between them from the top bar. An organization always keeps at least one owner.
- **Email:** any SMTP provider through Nodemailer (`MAIL_DRIVER=smtp`, see `.env.example`). Researchers can email testers their own task-test links; only a masked address (`j•••@example.com`) is kept with each link.
- **Password reset:** "Forgot your password?" emails a link that works once, for an hour. The reply is the same whether or not the email has an account. Setting a new password signs the account out of every other browser. Invite and reset tokens are stored only as SHA-256 hashes.
- **Data retention:** each organization chooses how long tester data is kept (7 days to 2 years, default 90 days) under **Settings**. A sweep runs every hour inside the app (`RETENTION_SWEEP_MINUTES`), or from an external cron through `POST /api/internal/retention` with `CRON_SECRET`. It deletes recording files first and database rows second, so a storage failure is retried rather than leaving orphaned files. A Postgres advisory lock keeps instances from sweeping at the same time. Researchers can also delete a single session (for a tester's deletion request), and owners can delete a whole study.

## Not done yet (before real customers)

- Bot and abuse detection beyond rate limits (for example CAPTCHA on signup, or blocking known bad networks).
- Finding every session of one tester across studies (deletion requests currently go session by session), and deleting a whole organization.
- Email address verification at signup, two-factor sign-in and single sign-on (SAML/OIDC) for larger customers.
- The global control plane for multi-region signup, and a second region.
- A queue in front of ingest and ClickHouse for analytics, when volume needs them.
- Moderated sessions (LiveKit) and native mobile SDKs.
- A privacy review of the consent texts and a DPA template, with a lawyer.
