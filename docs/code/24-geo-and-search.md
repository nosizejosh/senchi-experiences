# 24 GEO and search: sitemap, robots.txt, llms.txt, JSON-LD

How search engines and AI assistants learn what we sell (#27, #117, D34). Everything here comes from **published records only**, with the same rules as the guest pages (docs/code/22):
- themes that aren't hidden;
- products with status `published`;
- partners with at least one published product.

Drafts, placeholder partners, net rates and guest data never appear.

## Files

| File | What it does |
| --- | --- |
| `layers/catalogue/shared/utils/geo.ts` | Pure builders: `sitemapXml`, `robotsTxt`, `llmsTxt`, `llmsFullTxt`, and the JSON-LD nodes `organizationLd`, `themeLd`, `faqLd`, `experienceLd`, `partnerLd`, plus `ldScript` to wrap them. Unit-tested in `tests/unit/catalogue/geo.test.ts`. |
| `layers/catalogue/server/utils/geoRecords.ts` | `loadGeoRecords()` reads the published records (cached for 10 minutes); `geoSite(event)` gives the site's origin (`NUXT_APP_URL`, else the request's origin), name and booking state. |
| `layers/catalogue/server/routes/{robots.txt,sitemap.xml,llms.txt,llms-full.txt}.ts` | The four public routes. Each response is cached by browsers and the CDN for 10 minutes. |
| `layers/catalogue/app/composables/useGeoSite.ts` | The same site values for pages. |

`public/robots.txt` was removed: robots.txt is now a route, so its `Sitemap:` line carries the real address.

## robots.txt

One group for everyone and one naming the AI crawlers: GPTBot, OAI-SearchBot, ChatGPT-User, ClaudeBot, Claude-User, Claude-SearchBot, PerplexityBot, Perplexity-User, Google-Extended and Applebot-Extended. Both groups allow `/` and disallow `/admin`, `/checkout`, `/booking`, `/api/` and the sign-in pages. The rules are repeated in the AI group because a crawler that finds a group naming it ignores the `*` group. To add a crawler, add it to `AI_CRAWLERS`.

## JSON-LD on pages

Each page adds one `<script type="application/ld+json">` holding a `@graph`, built with `ldScript`. It escapes `<` so page text can never close the tag.

| Page | Nodes |
| --- | --- |
| `/` | Organization (82Brands), TravelAgency (the site, `parentOrganization` 82Brands), WebSite |
| `/<theme>` | TouristTrip, and FAQPage when the theme has questions |
| `/experiences/<slug>` | Product and TouristTrip. An Offer in GHS only once a guest price is set: `PreOrder` until booking opens, `InStock` after |
| `/partners/<slug>` | LocalBusiness, with `makesOffer` for each published product |

Draft previews (`?preview=1`) carry no structured data.

## llms.txt

`/llms.txt` follows the llmstxt.org shape:
- a `#` title and a `>` summary;
- one line on whether booking is open;
- link lists of occasions, experiences and partners;
- an API link to `/api/v1/openapi.json` (`docs/code/31-public-api.md`);
- an Optional link to `/llms-full.txt`.

The full file adds each theme's tagline, summary and FAQs, and each experience's price (with "fees included"), duration, group size, booking mode, meeting point, description and inclusions, then its page's **Questions** under `#### Questions`: the same `productFaqs()` list the page shows and marks up (D96, #391, D154). For that, `loadGeoRecords()` also loads each product's own terms and schedule as `GET /api/experiences/:slug` does (rules still in force, closed days in the next 90; two queries for all products), and `geoSite()` gives the seller's name. Link text has brackets and line breaks removed so records can't break the Markdown.

## Checks

- Unit tests cover escaping, absolute URLs, the crawler list, the booking-open wording, offers only when priced, and each product's Questions in llms-full.txt.
- The smoke test checks:
  - robots.txt names GPTBot and ClaudeBot and points at the sitemap;
  - the sitemap lists themes but not the draft cruise, placeholders or `/admin`;
  - both llms files answer, and llms-full.txt has Questions;
  - `scripts/llms-check.mjs`: every product's Questions in llms-full.txt match its page's FAQPage markup, in order;
  - the home and a theme page carry their JSON-LD.

Measuring AI-referred visits comes later (#122). The public API that llms.txt will link to is #118.
