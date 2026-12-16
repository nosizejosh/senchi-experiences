---
title: Platform switches
order: 4
audience: [sys-admin]
---

# Platform switches

**Settings in the back office.** Some settings change from System instead of Railway, take effect within a minute and are recorded in the audit log:

- **System → Suggestions** (#216): the points the planner gives when it picks a stay for a trip (made for the occasion, the feel and spend asked for, empty beds, units put together, tight, the host's own stay, on request, and the price bands for stays with none set). Change a number and the **Try a trip** list on the right re-ranks at once, with each stay's points broken down, before you save. **Save** applies them to guests; **Undo changes** goes back to what's saved; **Back to the defaults** puts the code's defaults in the boxes (save to apply). Sys-admins only.

## Railway variables

Some behaviour is controlled by **Railway variables** (service → Variables). Changing one restarts the service in about a minute; no code change is needed. Secrets (keys, passwords) also live only here: never in chat, email or code.

| Variable | Default | What it does |
| --- | --- | --- |
| `NUXT_TENANT_SIGNUP_ENABLED` | `false` | `true` lets any business sign up and create its own host organisation, and approves partner → host requests at once. `false`: invitation only. |
| `NUXT_PAYOUTS_ENABLED` | `false` | `true` lets sys-admins send partner payouts. Leave `false` except while paying or testing. |
| `NUXT_GITHUB_ISSUES_TOKEN` | not set | The Test Lab opens a GitHub issue when a tester's failure is accepted (D64, #283 for how to make the token). Not set: reports can still be accepted, with no issue or linked by number. |
| `NUXT_GOOGLE_CLIENT_ID`, `NUXT_GOOGLE_CLIENT_SECRET` | unset | Both set: "Continue with Google" appears on sign-in. Invitations still apply. |
| `NUXT_PAYSTACK_SECRET_KEY` | test key | `sk_test_…` until go-live, then `sk_live_…` (slice 5). |
| `NUXT_PAYSTACK_WEBHOOK_SIGNING_SECRET` | unset | Set once Paystack shows a webhook signing secret; until then the older signature is checked. |
| `NUXT_SUPER_ADMIN_EMAILS` | — | Who is kept as `sys-admin` at every start. |
| `NUXT_SUPER_ADMIN_INITIAL_PASSWORD` | — | Only used on an empty database. Delete it after the first sign-in. |
| `NUXT_PUBLIC_APP_NAME` | Senchi Experiences | The name in browser tabs ("Payments · 82Brands · Senchi Experiences"), on the home page and on sign-in. Change it when the brand is chosen (#21). |
| `NUXT_PLATFORM_ORG_NAME`, `NUXT_PLATFORM_ORG_SLUG` | 82Brands, `82brands` | The platform organisation created at start-up. |
| `NUXT_WEATHER_USER_AGENT` | not set | Weather-aware plans (#135, D181): forecasts from MET Norway for outdoor stops, warnings to guests and moves. Off until set. Set it to the site's name and a contact, like `SenchiExperiences/1.0 (bookings@yourdomain)`, only after a person has read and accepted MET Norway's terms (https://docs.api.met.no/doc/TermsOfService). |
| `NUXT_GROUP_JOIN_CODE` | `true` | Shared trip plans (D161): `true` texts a 6-digit code to a Ghana mobile before someone starts or joins a group plan, so nobody votes as someone else. `false`: a first name and number are enough (use on staging while texts are held, or if SMS costs too much). |
| `NUXT_PWA_SELF_DESTROY` | unset | The guest app's kill switch: `true` and redeploy removes the app's saved copies and service worker from every phone. Only when a release breaks the app itself; delete it and redeploy afterwards. See `10-guest-app.md`. |

The full list with explanations is in `.env.example` in the repository.

## Setting up Google sign-in

1. [Google Cloud Console](https://console.cloud.google.com/) → choose or create a project → **APIs & Services → OAuth consent screen**: External; app name; support email; add your domain.
2. **Credentials → Create credentials → OAuth client ID** → Web application.
3. **Authorised redirect URI:** `https://senchi-experiences-production.up.railway.app/api/auth/callback/google` (and later the brand domain's equivalent).
4. Copy the client ID and secret into Railway as `NUXT_GOOGLE_CLIENT_ID` and `NUXT_GOOGLE_CLIENT_SECRET`.
5. After the restart, `/signin` shows **Continue with Google**.
