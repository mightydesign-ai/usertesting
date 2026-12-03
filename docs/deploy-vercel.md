# Deploy a test copy on Vercel (free)

This sets up one region ("cell") of Usertest on free plans:

| Piece | Service | Where |
| --- | --- | --- |
| App (pages, API, snippet) | Vercel Hobby | Montréal (`yul1`) |
| Database | Supabase Free (Postgres) | Canada (Central), `ca-central-1` |
| Recording files | Supabase Storage (S3-compatible) | the same Supabase project |
| Daily data cleanup | Vercel Cron | calls `/api/internal/retention` once a day |

**Limits of the free plans** (check them before inviting real customers):

- Vercel's free Hobby plan is meant for personal, non-commercial projects. Move to Pro before you sell the product.
- Uploads are capped at 4.5 MB per request on Vercel. The snippet splits recordings into smaller pieces, and screen-share video is recorded at about 1 Mbit/s (about 0.6 MB per 5-second piece), so normal use stays well under it.
- Vercel Cron runs at most once a day on Hobby, so expired data is deleted daily instead of hourly.
- Supabase Free gives 500 MB of database and 1 GB of file storage, and **pauses a project after a week without activity**. You can restore it from the Supabase dashboard.
- Email isn't set up, so invitations show a link to copy instead (see "Email" below).

## 1. Supabase: database and file storage

1. Create a free account at supabase.com and a **new project**. Region: **Canada (Central)**. Save the database password it shows.
2. **Database connection string.** Open *Connect*, choose **Session pooler**, and copy the URI. It looks like
   `postgresql://postgres.<ref>:<password>@aws-0-ca-central-1.pooler.supabase.com:5432/postgres`.
   Use the session pooler (port 5432), not the transaction pooler (6543): the app uses Postgres advisory locks, which need a session.
   Don't add `?sslmode=...`; TLS is configured with the certificate below.
3. **CA certificate.** In *Project Settings → Database → SSL configuration*, download the certificate. You'll paste its contents into `DATABASE_CA_CERT`.
4. **Storage bucket.** In *Storage*, create a bucket named `recordings`. Leave it **private**.
5. **Storage keys.** In *Storage → S3 Configuration* (S3 access keys), create an access key. Note the endpoint (`https://<ref>.storage.supabase.co/storage/v1/s3`), the region, the access key ID and the secret.

## 2. Vercel: the app

1. Create a free account at vercel.com and sign in with GitHub.
2. **Add New → Project**, import `mightydesign-ai/usertesting`. Give Vercel access to that repository when asked.
3. Set **Root Directory** to `apps/web`. Leave the framework as Next.js; the install and build commands come from `apps/web/vercel.json`.
4. Add these **environment variables** (Production and Preview):

| Name | Value |
| --- | --- |
| `DATABASE_URL` | the Supabase session pooler URI |
| `DATABASE_CA_CERT` | the full contents of the downloaded certificate, including the BEGIN/END lines |
| `PG_POOL_MAX` | `2` |
| `REGION` | `ca` |
| `REGIONS` | `ca=Canada` |
| `AUTH_SECRET` | 32+ random characters (e.g. from `openssl rand -base64 48`) |
| `CRON_SECRET` | another 32+ random characters (Vercel Cron sends it automatically) |
| `STORAGE_DRIVER` | `s3` |
| `S3_BUCKET` | `recordings` |
| `S3_ENDPOINT` | the Supabase storage endpoint |
| `S3_REGION` | the region shown on the Supabase S3 page (`ca-central-1`) |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | the Supabase storage keys |
| `TRUSTED_IP_HEADER` | `x-real-ip` (set by Vercel, so per-visitor rate limits work) |
| `SOURCE_URL` | `https://github.com/mightydesign-ai/usertesting` (AGPL: links the source in the footer) |

   `PUBLIC_URL` is optional: without it the app uses the project's `*.vercel.app` production address. Set it when you add a custom domain.

5. **Deploy.** The build runs the database migrations, then builds the app. When it finishes, open the address Vercel shows, check `/api/health` returns `{"ok":true,...}`, and sign up.

If the deploy says the `yul1` region isn't available on your plan, change `"regions"` in `apps/web/vercel.json` to `["iad1"]` (Washington, D.C.). Functions would then run in the US while the data stays in Canada.

## 3. Check it works

- `/api/health` shows `"ok": true`.
- Sign up, create a recording study, set it to Live, and install the snippet on a test page (any static page works, for example a GitHub Pages site).
- Run a task test in screen-share mode from a desktop browser and replay it.
- In Vercel, *Settings → Cron Jobs* lists the daily cleanup job.

## Email

Without email set up, the app shows team invitation links on screen for you to send yourself. Password reset and emailing testers need it. To turn email on, add an SMTP provider:

```
MAIL_DRIVER=smtp
SMTP_URL=smtps://<user>:<password>@<smtp host>:465
MAIL_FROM=Usertest <no-reply@your-domain>
```

## Backups and monitoring

- **Backups.** Supabase Free has no downloadable backups. For a test copy that's fine. Before real customers, move to a paid plan with daily backups and point-in-time restore, or run `pg_dump` on a schedule.
- **Monitoring.** Point a free uptime monitor (for example UptimeRobot or Better Stack) at `https://<your address>/api/health`. It returns 503 when the database is unreachable. Vercel's dashboard shows function logs and errors.
