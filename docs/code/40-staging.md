# 40 Staging: where testers test

Decision D118, issue #284. Production for real guests comes at go-live (#419, with #53).

## What staging is

Staging is the Railway environment that deploys `develop`. Today it is the project's only environment. Railway named it `production` when it was created, and its address is https://senchi-experiences-production.up.railway.app. It stays staging after go-live, and nothing moves out of it.

| Part | Staging |
| --- | --- |
| Code | `develop`, after its migration where there is one (Wait for CI, D29, D522) |
| Database | Its own Supabase project (London), migrated and seeded by `migrate.yml` from the repository secret `SUPABASE_DATABASE_URL` |
| Payments | Paystack **test** keys only, for good. Test cards and test mobile money (`docs/paystack-test-guide.md`) |
| Messages | Held by the outbox: `NUXT_MESSAGES_LIVE` is never set here. Only the super-admins and `NUXT_MESSAGES_ALLOWLIST` get email (`35-one-way-doors.md`) |
| Test data | The catalogue seeds, loaded by `migrate.yml`, plus what testers create. Each test plan's section 0 says what to set up |
| Test Lab | Testers, rounds, reports, screenshots and pay records live in staging's database. Testers sign in at `/lab` on staging and never on production |

Production (#419, D132, `42-production.md`) is a new Railway environment that deploys `master`, with its own Supabase project, live keys, messages switched on and the brand domain. Testers have no accounts there.

## Running cost

Staging is the environment Railway already bills, so #284 adds no new cost. It keeps running after go-live, paid from 82Brands profit (Finance). Estimates, not quotes:

- **Railway:** the Hobby plan is US$5 a month, and that includes US$5 of usage. Today the one environment fits in it, or nearly. Once production exists, the two environments share that US$5, and staging's share of the usage runs about US$5 to US$7 a month (one Node service, always on, about 0.5 GB of memory at US$10 per GB a month, plus a little CPU). That is about GH₵65 to GH₵90 at about GH₵12.8 to the dollar, the card rate for online subscriptions in December 2026.
- **Supabase:** the free plan (two active projects, 500 MB per database). It pauses a project after a week with no database activity, but the background worker reads the job queue all day, so staging stays awake. If it ever pauses, open the project in Supabase to restore it.

## Josh's steps (browser, once)

Do these on a laptop. None of them changes how the site works for anyone.

**A. Name the environment**

1. Open https://railway.com/dashboard and open the Senchi project.
2. Open the environment menu at the top of the page (it says `production`). Choose **Settings → Environments**. If there is a rename option, rename it to `staging`. If there isn't, skip this: the name is only a label.
3. The address stays the same. Open https://senchi-experiences-production.up.railway.app/signin and sign in, to be sure.

**B. Check what it deploys**

4. Open the web service, then **Settings**. Under **Source**, the branch must be `develop` and **Wait for CI** must be on.

**C. Check the keys are test keys**

5. Open the service's **Variables**. Click the eye on `NUXT_PAYSTACK_SECRET_KEY` and read only its first 8 characters: they must be `sk_test_`. Hide it again, and don't copy it anywhere. If it starts `sk_live_`, stop and tell the Site chat.
6. `NUXT_MESSAGES_LIVE` must be missing or `false`.

**D. Let testers' email through**

7. Still in **Variables**, find `NUXT_MESSAGES_ALLOWLIST`, or add it with **New Variable**. Its value is the testers' email addresses, separated by commas. `@example.com` lets a whole domain through. Railway redeploys by itself.
8. Add each new tester's address here before adding them in System → Test Lab. Their "Forgot password" email needs it.

**E. Name the database**

9. Open https://supabase.com/dashboard and open the project the site uses. Under **Project Settings → General**, rename it `senchi-staging`. This is a label too, and it changes no connection string.

**F. Keep Paystack's webhooks apart**

10. In the Paystack dashboard, in **Test mode**, go to **Settings → API Keys & Webhooks**. **Test Webhook URL** must be `https://senchi-experiences-production.up.railway.app/api/payments/webhooks/paystack`.
11. Leave **Live Webhook URL** empty. It goes to the production address at go-live (#419, #53), never to staging.

**G. Check**

12. Open https://senchi-experiences-production.up.railway.app/api/health. It should show `"ok":true`, `"db":true` and `"worker":true`.
13. Sign in as a tester (or ask one to) and open `/lab`. Their rounds are there.

Then report back to the Site chat with "staging done", or with the step number that didn't match.

## Rules

- Live keys never go on staging, and `NUXT_MESSAGES_LIVE` is never set here. A live key is refused anywhere but production (D132): staging's `/api/health` shows `"env":"staging"` and `"payments":"test"`, and `"payments":"refused"` means a live key was put here.
- Testers book only on staging. A bug found on production is reproduced on staging, or locally on the production build (`learnings.md`), never by testers on the live site.
