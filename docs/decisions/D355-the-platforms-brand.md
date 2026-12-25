## 2026-12-25 — D355: The platform trades as Show Up And Go, and its name has one source

- **Decision (Josh, #870):** the platform's name is **Show Up And Go**, short form **ShowUpGo**, operated by 82Brands, the seller on receipts and terms. Senchi Retreat is its first host and keeps its own name everywhere it is the host.
  - **Settings:** `NUXT_PUBLIC_BRAND_NAME` (required) and `NUXT_PUBLIC_BRAND_SHORT` (optional), with `_URL`, `_CAMPAIGN_URL` and `_TAGLINE` (all optional). A later rename is two values and a redirect; the header's words follow, and a new logo is a design job.
  - **One source:** `siteBrand()` on the server, `useSiteBrand()` on pages (`layers/themes/shared/utils/siteBrand.ts`). `short` is the short form, or the name when there is none. Code asks for `name` where there is room (titles, the header, receipts, JSON-LD, emails) and `short` where there isn't (texts, the two-step sign-in page and the authenticator's entry, which must match). It never asks which brand it is.
  - **The home-screen label** (`label`) is at most 12 characters: the short form, else the first words of the name that fit. It and the manifest are fixed when the site is built, so a new name needs a redeploy.
  - **The logo:** people seen from above around a gap, and you arriving as the exclamation mark, on lagoon green (Josh, 25 Dec, asked for the exclamation, and for people rather than petals, then left the pick to Claude: D2 on lagoon, for both the wordmark and the icon). The exclamation is only in the logo: in words the name is Show Up And Go. On quiet occasions a calm version stands in: six people, one colour, no exclamation. One drawing (`brandMark.ts`) makes the header, the icons and the files (`docs/code/25-design-system.md`).
  - **The tagline** sits beside the name in the header on wide screens, the app's description and email footers, only when set.
  - **Addresses have no default:** our own domain is never in code (D101). `wedeygo.com` never appears in a canonical link.
  - **Required** means receipts and booking messages wait when no name is set, as for the seller (D141). `/api/health` says `brand`: `set`, `retired` or `missing`.
  - `NUXT_PUBLIC_APP_NAME` and `NUXT_APP_NAME` are retired: read as the name for one release, with a warning in the log.
  - **WhatsApp's templates don't say the name:** Meta shows the display name above each, so a rename needs no new approval.
- **Why:** D1 made the brand a configuration value, but the working name was written into 91 places and the setting reached one of them.
- **Replaces:** D1's working name, and its "volta" and "Ghana" candidates.
- **Not in this:** ids no one reads stay as they are (booking codes `SNCH-`, the app's cache names, the assistants' server id `senchi-experiences`, the repository's name), since changing them would lose saved plans and links.
