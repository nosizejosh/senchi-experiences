# 42 Production: where real guests book

Decision D132, issue #419. Staging (`40-staging.md`, D118) stays the environment that follows `develop`, for testers. Production is a second Railway environment that deploys `master`, with its own database, its own secrets and, from go-live (#53), Paystack live keys.

## Staging and production side by side

| Part | Staging | Production |
| --- | --- | --- |
| Code | `develop`, after the checks pass | `master` (releases and hotfixes), after the checks pass |
| Database | Supabase project `senchi-staging` (free plan), secret `SUPABASE_DATABASE_URL` | Its own Supabase project `senchi-production`, on the free plan in its own organisation until real bookings are regular or another of D244's reasons comes, egress among them, then Pro (D466); a nightly encrypted backup meanwhile (#579); secret `PRODUCTION_DATABASE_URL` |
| Migrations | `migrate.yml` job **migrate (staging)** when `supabase/` or the seeds change on `develop` (D522) | `migrate.yml` job **migrate (production)** when `supabase/` or the seeds change on `master` |
| Seeds | Catalogue seeds plus test data (stock photos, test lodges, test units) | Catalogue seeds only: `NUXT_SITE_ENV=production` skips all test data |
| Paystack | Test keys only, for good | Test key until go-live, then the live key (#53) |
| Messages | Held by the outbox; super-admins and `NUXT_MESSAGES_ALLOWLIST` only | `NUXT_MESSAGES_LIVE=true` from go-live |
| Auth secret | Its own `NUXT_BETTER_AUTH_SECRET` | A different one: a staging session never works on production |
| Address | https://senchi-experiences-production.up.railway.app | Railway's generated address until section I, then https://showupandgo.com |
| Test Lab | Testers sign in here | No tester accounts |

## How the code tells them apart

`layers/payments/server/utils/liveKeys.ts`:

- `siteEnv()` is `production` only when **both** hold on Railway: `NUXT_SITE_ENV=production`, and Railway's own `RAILWAY_GIT_BRANCH` is `master`. Railway's Duplicate Environment copies variables, so the variable alone could end up on staging; staging deploys `develop`, so its branch never matches. Railway calls staging `production` (D118), so its environment name is never used. Off Railway (a laptop, CI) it is `local`.
- Outside production only a test key (`sk_test_…`) is used. Any other key is refused in `paystackBase()`, which every Paystack call goes through: checkout, verify, refunds, the reconcile listing and every transfer call. The other payout gateways follow the same rule: Flutterwave only with a test key and PawaPay only on its sandbox (`payoutGatewayRefused()`). The caller gets 503 ("A live Paystack key is refused outside production"), nothing leaves the server, and a payout's pay now fails clearly (never "unclear", so it is never left `sending`). The server also says it once at start-up in the log.
- `GET /api/health` shows `"env"` (`production`, `staging`, `local`) and `"payments"` (`test`, `live`, `refused`, `none`), never the key.

Proof: `tests/unit/payments/live-keys.test.ts` (the rule, every call refused before any request, a transfer failed clearly, no Paystack address outside `paystackBase()`), and the smoke test's health check (`"env":"local"`, `"payments":"test"`, no key in the reply).

## Running cost (estimates, not quotes; from 82Brands profit)

| Item | US$ a month | About GH₵ a month |
| --- | --- | --- |
| Railway: one more always-on Node service (about 0.5 GB of memory at US$10 per GB a month, plus a little CPU), on the same Hobby plan as staging | 6 to 8 | 75 to 100 |
| Supabase for production: the free plan at first, in its own organisation (D244) | 0 | 0 |
| **Production in all, at first** | **6 to 8** | **about 75 to 100** |
| Later, Supabase Pro for that organisation (daily backups kept 7 days, no pausing; the US$10 compute credit covers its Micro database), when real paid bookings reach about 10 a month, the database passes 400 MB, egress passes 4 GB in a billing cycle, or Finance asks (D244, D466) | +25 | +320 |

Cedis at about GH₵12.8 to the dollar, the card rate for online subscriptions in December 2026. Staging carries on at US$5 to 7 (D118), about GH₵65 to 90 at the same rate. Paystack's fees come out of each payment and aren't a running cost. The brand domain is #21's. The estimate is posted to Finance in the Department Inbox (15 December 2026, due 31 January 2027).

## Josh's steps (browser, once, on a laptop)

**Before you start:** the release that contains #419 must be merged to `master` (its `migrate.yml` has the production job and its code has the block; `master` was still 0.2.0 when #419 was written). Nothing here starts a Supabase bill: production's database starts on the free plan (D244). Do A to F about two weeks before you expect the first real guest to book, so production can be tried on a test key first. G is that first real booking, with #53, and needs the nightly backup (C2, D245) running and a test restore done first. Report back to the Site chat with "production done", or the step number that didn't match.

**A. Staging's name first**

1. If D118's step A (renaming staging's Railway environment to `staging`) isn't done, do it now, so the new one can be called `production`. If Railway can't rename it, call the new one `live` in step 9 instead: names are only labels here.

**B. Production's database**

2. Open https://supabase.com/dashboard. Open the organisation menu at the top left and choose **New organization**. Name it `82Brands production`, plan **Free**. (The free plan allows two active projects in all: staging and this one. If Supabase refuses, pause or delete any other free project you no longer use.)
3. In that organisation choose **New project**. Name `senchi-production`, region **West EU (London)**. Choose **Generate a password**, and save it in your password manager as "Supabase senchi-production". Create.
4. Nothing to set in **Billing** while the organisation is free. When it's time for Pro (D244), open this organisation's **Billing**, choose **Change plan**, pick **Pro**, pay with the 82Brands card, and check **Spend cap** is on. The project and its data stay as they are.
5. When the project is ready, click **Connect** at the top. Choose **Session pooler**, and copy the connection string. Replace `[YOUR-PASSWORD]` in it with the saved password. Keep it in the password manager, next to the password.

**C. Let GitHub migrate it**

6. Open https://github.com/nosizejosh/senchi-experiences/settings/secrets/actions and choose **New repository secret**. Name `PRODUCTION_DATABASE_URL`, value the connection string from step 5. Add secret. Then open the **Variables** tab on the same page, choose **New repository variable**, name `PRODUCTION_EXISTS`, value `true`. From now on a release fails its production migration, rather than deploy, if the secret goes missing.
7. Open https://github.com/nosizejosh/senchi-experiences/actions/workflows/migrate.yml, choose **Run workflow**, pick branch **master**, and run it.
8. Open the run when it finishes. The job **migrate (production)** must be green, and its last step must say `Seeded (production: no test data)`. The staging job is skipped on master; that's right. If there is no **migrate (production)** job, the release with #419 isn't on `master` yet: stop.

**C2. The nightly backup (#579, D245)**

Production starts on Supabase's free plan, which keeps no backups (D244), so GitHub backs it up every night, encrypted to a key only you hold. Once, in PowerShell on your laptop:

8a. Install age: `winget install FiloSottile.age`, then close and reopen PowerShell.
8b. Make the key pair: `age-keygen -o senchi-backup-key.txt`. It prints `Public key: age1…`.
8c. Open `senchi-backup-key.txt` in Notepad, copy all of it into your password manager as "Senchi backup key (age)", then delete the file: `Remove-Item senchi-backup-key.txt`. Without this key no backup can be read; nobody else has it.
8d. On https://github.com/nosizejosh/senchi-experiences/settings/variables/actions add three repository **variables**: `BACKUP_AGE_RECIPIENT` = the `age1…` public key; `BACKUP_ALERT_TO` = the addresses to tell when a backup fails, the same as production's `NUXT_ATTENTION_EMAILS`, comma separated (change both together); `BACKUP_ALERT_FROM` = the sender the server uses, e.g. `Show Up And Go <hello@…>` (an address on your Resend domain).
8e. In Resend (https://resend.com/api-keys) choose **Create API key**: name `GitHub backup alerts`, permission **Sending access**, domain the one the server sends from. On the GitHub **Secrets** tab add it as `RESEND_API_KEY`. A key of its own, so it can be revoked without touching Railway's.
8f. Open https://github.com/nosizejosh/senchi-experiences/actions/workflows/backup.yml, choose **Run workflow** on `develop`. The run must be green, its log must say `Backed up … tables, … bookings`, and it must have one artifact, `senchi-production-backup`. From then on it runs every night at 02:17 GMT; a failure, or a run stopped at its time limit, emails the addresses in 8d. GitHub turns scheduled runs off in a repository with no pushes for 60 days and emails you first: if that happens, open that page and choose **Enable workflow**.
8g. Once, try a restore of that first backup on your laptop (below, "Restoring the nightly backup", into a local database), so you know the key and the steps work before you need them.

**D. Production's Railway environment**

9. Open https://railway.com/dashboard and the Senchi project. In the environment menu at the top, choose **New Environment**, then **Duplicate environment**, from `staging`. Name it `production`. Duplicating copies every staging variable, so step 11 changes the ones that must differ.
10. In the new environment, open the web service, then **Settings**. Under **Source**, set the branch to `master` and turn **Wait for CI** on. Under **Networking**, choose **Generate Domain**, and note the address.
11. Open the service's **Variables** in the new environment. Change these, and only in this environment:

| Variable | Value |
| --- | --- |
| `NUXT_SITE_ENV` | `production` (new variable) |
| `NUXT_DATABASE_URL` | the connection string from step 5 |
| `NUXT_BETTER_AUTH_SECRET` | a new secret, made with the PowerShell line below |
| `NUXT_APP_URL` | `https://` and the address from step 10; `https://showupandgo.com` once section I is done |
| `NUXT_PUBLIC_BRAND_NAME` | `Show Up And Go` (required, D355: receipts wait for it) |
| `NUXT_PUBLIC_BRAND_SHORT` | `ShowUpGo` |
| `NUXT_PUBLIC_BRAND_URL` | `https://showupandgo.com` |
| `NUXT_PUBLIC_BRAND_CAMPAIGN_URL` | `https://wedeygo.com` |
| `NUXT_PUBLIC_BRAND_TAGLINE` | `Have fun` (D420) |
| `NUXT_PUBLIC_BRAND_TAGLINE_QUIET` | `Be there`: quiet occasions' own (D420) |
| `NUXT_APP_NAME`, `NUXT_PUBLIC_APP_NAME` | delete both: retired (D355). A change to the brand needs the latest commit deployed again: the installed app's name is fixed when the site is built |
| `NUXT_SUPER_ADMIN_INITIAL_PASSWORD` | a new password from your password manager; delete this variable after your first sign-in |
| `NUXT_PAYSTACK_SECRET_KEY` | leave the test key until G |
| `NUXT_PAYOUTS_ENABLED` | `false` |
| `NUXT_PUBLIC_BOOKING_OPEN` | missing or `false` until G, so nobody books on production on a test key |
| Files (`NUXT_APP_STORAGE`) | if it is `r2` or `s3`, create a second bucket named `senchi-production` in the same Cloudflare (or S3) account and set `NUXT_CF_R2_BUCKET_NAME` and `NUXT_CF_R2_PUBLIC_URL` (or `NUXT_S3_BUCKET_NAME` and `NUXT_S3_PUBLIC_URL`) to it, so partners' documents and photos never land in staging's bucket. If it is `local` or missing, nothing to do |
| `NUXT_GOOGLE_CLIENT_ID`, `NUXT_GOOGLE_CLIENT_SECRET` | if set: in Google Cloud Console → APIs & Services → Credentials → the OAuth client, add `https://<the address from step 10>/api/auth/callback/google` under **Authorised redirect URIs**. Otherwise delete both here and Google sign-in is simply hidden |

To make the auth secret, open PowerShell and run this line, then paste the 64 characters it prints:

```powershell
$b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); ($b | ForEach-Object { $_.ToString('x2') }) -join ''
```

The email (Resend) and SMS (Arkesel) keys stay the same: they belong to 82Brands' accounts, the server alone reads them, and the outbox decides who is sent to (`35-one-way-doors.md`).

12. Delete these from the production environment: `NUXT_MESSAGES_ALLOWLIST` and `NUXT_GITHUB_ISSUES_TOKEN` (testers and the Test Lab stay on staging). `NUXT_MESSAGES_LIVE` must be missing until G.
13. Choose **Deploy** (or **Apply changes**). Railway builds `master`.

**E. Check**

14. Open `https://<the address from step 10>/api/health`. It must show `"ok":true`, `"db":true`, `"worker":true`, `"env":"production"` and `"payments":"test"`.
   - `"env":"staging"` means `NUXT_SITE_ENV` or the `master` branch didn't take. Stop and tell the Site chat: a live key would be refused there.
15. Open https://senchi-experiences-production.up.railway.app/api/health (staging). It must show `"env":"staging"` and `"payments":"test"`. In staging's **Variables**, `NUXT_SITE_ENV` must be missing, and under **Settings → Source** the branch must still be `develop`.
16. Sign in on production with your super-admin email and the password from step 11, set up two-step sign-in, then delete `NUXT_SUPER_ADMIN_INITIAL_PASSWORD` from production's variables.

**F. Paystack, before go-live**

17. Leave Paystack's **Live Webhook URL** empty until G. Paystack has one **Test Webhook URL**, and it stays on staging's address, so a test payment on production confirms when the guest comes back to the booking page or at the next reconcile, not by notice. Staging may log a notice for a reference it doesn't know; that's harmless.

**G. Go-live (with #53, after the release that opens booking is on `master`)**

18. In production's Railway variables (never staging's), set `NUXT_PAYSTACK_SECRET_KEY` to the live secret key and `NUXT_PAYSTACK_WEBHOOK_SIGNING_SECRET` to the live signing secret, copied straight from the Paystack dashboard (**Live mode → Settings → API Keys & Webhooks**) into Railway and nowhere else. Wait for the redeploy.
19. Then, in the same Paystack page in **Live mode**, set **Live Webhook URL** to `https://<production address>/api/payments/webhooks/paystack`. (Keys first, so no live notice arrives before the server can check its signature.)
20. In System → Reminders → **WhatsApp messages** set **When an occasion can be booked, people who asked to hear** to **Aren't told**: with booking open and messages live, everyone waiting is told an hour later (#715, D339). Then set `NUXT_MESSAGES_LIVE` and `NUXT_PUBLIC_BOOKING_OPEN` to `true` on production.
21. Check `/api/health` on production shows `"payments":"live"`. Then follow #53's real payment and refund test, and `35-one-way-doors.md`'s go-live check (reset your password from an address not on the allowlist). When both pass, set it back to **Are told**, within 7 days of step 20.

**H. When Cloudflare goes in front (with the domain, #460; D172)**

22. Make a secret: in PowerShell, `-join ((1..40) | % { '{0:x}' -f (Get-Random -Max 16) })`. Put it in production's Railway variables as `NUXT_CF_EDGE_SECRET`, and nowhere else.
23. In Cloudflare, for the site's domain: **Rules → Overview → Create rule → Request Header Transform Rule**. Name it "Senchi edge key", apply it to **All incoming requests**, choose **Set static**, header name `X-Senchi-Edge`, value the same secret. Deploy.
24. Until both are set, rate limits count Cloudflare's own address rather than the guest's (guests at one Cloudflare edge share a limit). Nothing can be bypassed either way.

**I. The brand's domains (#870, D355)**

The four domains were bought at Bluehost on 25 December 2026. Cloudflare runs their DNS (free plan). Nothing here touches staging: it keeps its Railway address.

| Domain | What it does |
| --- | --- |
| `showupandgo.com` | the site: production on Railway |
| `showupgo.com` | 301 to the site, same page |
| `showupngo.com` | 301 to the site, same page; never printed |
| `wedeygo.com` | 301 to the site's home page, marked as the campaign so Growth can count it; never on receipts, quotes, corporate, family or funeral material |

Steps 25 and 26 can be done now, so all four addresses are held by us and not by a parking page. Step 27 waits for production (D). Do step 28 with 27: before that there is nothing to redirect to.

25. In Cloudflare, choose **Add a domain** for each of the four, plan **Free**. It shows two nameservers for each.
26. In Bluehost, open each domain's **DNS** or **Nameservers** page, choose custom nameservers and enter Cloudflare's two. Turn DNSSEC off there first if it is on. Cloudflare emails when each is active, usually within a day.
27. The site, `showupandgo.com`:
    - In Railway's **production** environment: the web service → **Settings → Networking → Custom Domain**, add `showupandgo.com`. It shows a CNAME value and a TXT record; both are needed.
    - In Cloudflare → `showupandgo.com` → **DNS**: add the CNAME (name `@`, target Railway's value, **Proxied**), the TXT exactly as shown, and a CNAME `www` → `showupandgo.com`, **Proxied**.
    - **SSL/TLS → Overview**: **Full**. Not Flexible (it loops) and not Full (strict), which Railway says won't work.
    - **Rules → Redirect Rules**: hostname equals `www.showupandgo.com`, **Dynamic**, `concat("https://showupandgo.com", http.request.uri.path)`, 301, **Preserve query string** on.
    - When Railway shows the domain verified, set `NUXT_APP_URL` to `https://showupandgo.com` in production's variables. The sitemap, robots, canonical links, emails and receipts all follow it. If Google sign-in is on, add the new callback address (step 11).
    - Do section H now: Cloudflare is in front from here.
28. The three others, in each one's own zone: two **A** records, `@` and `www`, to `192.0.2.1`, both **Proxied** (an address that goes nowhere; Cloudflare answers first), then one redirect rule for **All incoming requests**, **Dynamic**, 301:
    - `showupgo.com` and `showupngo.com`: `concat("https://showupandgo.com", http.request.uri.path)`, **Preserve query string** on.
    - `wedeygo.com`: **Static**, `https://showupandgo.com/?utm_source=wedeygo&utm_medium=redirect&utm_campaign=wedeygo`, **Preserve query string** off.
29. Check in a private window: each of the three lands on `https://showupandgo.com`, `wedeygo.com` with its `utm_` words; `https://showupandgo.com/robots.txt` names `https://showupandgo.com/sitemap.xml`; `/api/health` says `"brand":"set"`.

Sources: Railway's [custom domains](https://docs.railway.com/networking/domains/working-with-domains) and Cloudflare's [redirect one domain to another](https://developers.cloudflare.com/fundamentals/manage-domains/redirect-domain/) (read 25 Dec 2026). Sending email from the new domain (Resend's records) is go-live's (#53).

## Restoring the nightly backup (D245)

Restore into a new Supabase project, or a database on your laptop to check one; never over the live database. The decrypted dump holds guests' details, so it goes straight from `age` into `pg_restore` and is never saved as a file. On a laptop, in PowerShell:

1. Open https://github.com/nosizejosh/senchi-experiences/actions/workflows/backup.yml and the green run for the night you want (each is kept 14 days). A green run with no artifact is a night nothing changed (D466): take the newest one before it that has one. Its log says `Production runs PostgreSQL N` and `Backed up … tables, B bookings`: note N and B. Download **senchi-production-backup** under **Artifacts** and unzip it: you get `senchi-production-<date>.dump.age`.
2. Install the tools once: `winget install FiloSottile.age` and `winget install -i PostgreSQL.PostgreSQL.N` with N from step 1 (`-i` shows the installer, so it asks for the password of the local `postgres` user: note it). Close and reopen PowerShell, then `$env:Path += ';C:\Program Files\PostgreSQL\N\bin'`.
3. In Notepad, paste the key from your password manager ("Senchi backup key (age)") and save it as `key.txt` in the same folder, with **Encoding: UTF-8** (age can't read PowerShell's default UTF-16).
4. The database's grants name four roles; make the ones that are missing:
   - **Test on your laptop:** `psql -U postgres -c "create role anon nologin" -c "create role authenticated nologin" -c "create role service_role nologin" -c "create role rls_client nologin"`, then `createdb -U postgres senchi_restore`. Use `postgresql://postgres:<the password from step 2>@localhost:5432/senchi_restore` below.
   - **For real, into a new Supabase project** (only when production's own project is lost, with the Site chat): make the project as in B and copy its session-pooler connection string; Supabase has the first three roles, so `psql "<connection string>" -c "create role rls_client nologin"`.
5. Decrypt straight into the restore (one line; `cmd /c` passes the bytes through unchanged, which PowerShell's own pipe may not):
   `cmd /c "age -d -i key.txt senchi-production-<date>.dump.age | pg_restore --no-owner -d <connection string>"`
   One error is expected and harmless: `schema "public" already exists`. Any other error: stop and tell the Site chat.
6. Delete the key file at once: `Remove-Item key.txt`.
7. Check it: `psql "<connection string>" -c "select count(*) from booking"` must show B from step 1.

A real restore then means pointing production at the new project: `PRODUCTION_DATABASE_URL` in GitHub (C) and `NUXT_DATABASE_URL` in production's Railway variables (D, step 11). Do that with the Site chat. Partners' files and photos are in the file store (R2 or S3), not the database: this backup doesn't hold them.

## Rules

- Live keys go only on production. If staging's health ever shows `"payments":"refused"`, a live key was put there: remove it and tell the Site chat.
- Never set `NUXT_SITE_ENV` on staging, and never point staging at `master`: staging is kept out of production by both.
- The same rule covers the other payout gateways (D12): outside production, Flutterwave takes only a test key (`FLWSECK_TEST…`) and PawaPay only its sandbox.
- Production's variables are changed only by Josh, in production's own Variables tab. A change made to staging is not copied.
- Never copy production's database into staging. Testers reproduce on staging with their own data (`learnings.md`).
- The backup's private key lives only in Josh's password manager. Never put it in GitHub, Railway or a chat, and never save a decrypted backup as a file (D245).
