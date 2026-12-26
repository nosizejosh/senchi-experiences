# Brand shortlist (issue #21)

For Josh to choose from. Nothing here is approved until the choice is recorded as a decision in `decisions.md` (it will replace the working name in D1).

## What the name has to do (D1)

- Be a regional brand that can sell more than Senchi, with **Senchi Retreat** as the flagship stay.
- Fit every theme in `seeds/themes.json`: a romantic weekend, a team day-out, a business trip and a funeral weekend. Anything playful or party-sounding fails the funeral theme.
- Be short, easy to say on the phone and easy to type on a phone keyboard in Ghana.
- Have a `.com` free, and no business in Ghana already trading under it.
- Avoid "Volta Escape(s)": Volta Escape Resort already trades at Old Akrade-Senchi.

The brand is configuration (D1). The seller on receipts and in the terms stays 82Brands (D6) whatever the brand is.

## Shortlist

Domain checks were run on 29 November 2026 against the `.com` registry (Verisign RDAP). "Free" means the registry had no record of the name on that day, the same answer it gave for a made-up control name. It is not a reservation: confirm at a registrar and buy on the same day.

| # | Name | `.com` | Trading check (web search, 29 Nov) | Fits | Weak spots |
| --- | --- | --- | --- | --- | --- |
| 1 | **Eastbound Ghana** | `eastboundghana.com` free; `eastboundgh.com` free; `eastbound.com` taken since 2000 | No business found trading as Eastbound in Ghana | Everything Senchi sells is east of Accra: Akosombo, the Volta Region, later Ada and the Krobo hills. Calm tone, works for funerals and business trips. Not tied to the lake, so a lodge in Ho or a beach in Ada still fits | Does not fit a later move west (Cape Coast) without a second brand. "Eastbound" alone is an ordinary English word, so the protectable mark is the full name and logo |
| 2 | **Volta Days** | `voltadays.com` free | None found | Warm, simple, covers day-outs and weekends. Says where it is | "Volta" is crowded (Volta Hotel, Volta Serene, Volta Escape), so it is weak as a trademark and easy to confuse. Ties the brand to one region |
| 3 | **Volta Weekends** | `voltaweekends.com` and `voltaweekend.com` free | None trading under the name; tour firms use "weekend in the Volta Region" as a description | Plain and searchable; matches how most guests will use it | Day passes and business trips are not weekends. Same "Volta" crowding as 2. `lakeweekends.com` is taken |
| 4 | **Go East Ghana** | `goeastghana.com` free | None found. The Ghana Tourism Authority's guides group these sites as "East Ghana" | Strong in adverts and on WhatsApp ("Go East this weekend") | Reads like a campaign line, not a brand. Too upbeat for the funeral theme |
| 5 | **Volta Journeys** | `voltajourneys.com` free | None found | Sounds established | Sounds like a tour operator. Under D7 the site sells as the booking agent of licensed operators, and the name should not suggest a licence 82Brands does not hold |
| 6 | **Weekender GH** | `weekendergh.com` free | None found | Not tied to any region, so it grows anywhere | Says nothing about the lake or the east. Same weekend-only problem as 3 |

Also checked and **taken**: `voltaway.com` (since 2021), `voltara.com` (since 2005), `lakeweekends.com` (since 2020), `eastbound.com` (since 2000).

## Recommendation

**Eastbound Ghana**, on `eastboundghana.com` with `eastboundgh.com` redirecting to it. Guests would see "Senchi Retreat, booked through Eastbound Ghana". It is the only name on the list that fits every theme, grows to other properties in the east, and stays clear of the crowded "Volta" names.

If you want the lake in the name, take **Volta Days**: short and warm, but a weaker mark.

## Not yet checked (do these before buying)

- [ ] Buy the `.com` at a registrar the same day you choose, and add the `gh` variant as a redirect. Cost: about US$10 to 15 a year per `.com` (**estimate**, not a quote). It comes from 82Brands, not Senchi build money.
- [ ] `.com.gh` availability with NIC Ghana. Not checked from here.
- [ ] Business-name search at the Office of the Registrar of Companies, and a trademark search at the Registrar-General. Not done; a web search only finds businesses that advertise online.
- [ ] Instagram, TikTok and Facebook handles, and the WhatsApp Business display name (WhatsApp checks the display name against the website, issue #29).

## After you choose

1. A pull request adds a decision to `decisions.md` naming the brand and domain (replacing the working name in D1) and updates the PRD's first row.
2. In Railway, set `NUXT_PUBLIC_BRAND_NAME` and `NUXT_PUBLIC_BRAND_SHORT` (D355; `docs/code/42-production.md`). No code change.
3. Point the domain at Cloudflare, then at Railway. That is its own issue in slice 4 (launch).
4. Logo and wordmark: a `later` issue, so the build is not blocked.

## Parked (29 November 2026)

Josh's feedback: Eastbound ties the brand to the east, and the platform should be able to grow anywhere. The next round should look at names with no place in them, then check which property or region names sit under that brand (for example "Senchi Retreat on <brand>"). The brand stays a configuration value, so the build is not waiting on this. Issue #21 stays open.
