# Phase 0 build plan

**Approved version.** Approved by merging the pull request that added it. Change it only by pull request. The timeline diagram is in the Claude Doc (https://claude.ai/artifact/25t7LzfDaLAcgMr6v27AKg).

**Status lives in GitHub Issues (D26):** one milestone per slice below, with the same dates; deferred work sits in the Phase 1 to 3 milestones.

Six two-week slices from Monday 30 November 2026 and a launch week take Phase 0 live by Sunday 28 February 2027. Claude Code builds each slice from the repository docs. Josh reviews and merges pull requests, tests on his phone, and handles the outside accounts. Each slice ends with something working on staging that Josh can try.

| Slice | Dates | Builds | Josh's part | Exit test |
| --- | --- | --- | --- | --- |
| 0. Foundation | 30 Nov to 13 Dec | Done 28 Nov: audit, new repository, billing removed, payments layer (collections and payouts), upgrades, docs, `CLAUDE.md`, docs guard, `.env.example`. Still to do: Railway, Supabase and staging set up; CDP WhatsApp code checked | Done: GitHub connected, docs merged. Still to do: open Railway and Supabase accounts | Guard blocks a test pull request; staging shows a page; a Paystack test charge passes through the new payments layer |
| 1. Catalogue and themes | 14 to 27 Dec | Schema and migrations, multi-tenant from the start (D24: `organization_id` and RLS on every tenant-owned table; partnerships; Senchi Retreat as the first host in seeds; partners seeded as partner organisations; estimate +2 to 4 days); seeds for 10 themes, 5 partners (estimated rates flagged) and 5 presets; theme tokens and re-skinning; theme, product and partner pages; sitemap; basic catalogue admin | Start Meta business verification and the WhatsApp number; start Paystack activation for 82Brands; approve the brand shortlist | All 10 theme pages render server-side on a phone and re-skin; interest sign-up stores a contact |
| 2. Plan and price | 28 Dec to 10 Jan | Design sprint first (#110, D33); conversational planner with voice input in place of the plain guided form (#111); v2 home and theme pages (#112); quality gates (#115); public read API with OpenAPI (#118); itinerary on the phone (IndexedDB); timeline view; pricing and policy engine; PWA caching; schedule rules to slots | Pick a design direction from the concept screens (week 1); check prices and policy wording on 10 sample itineraries | An itinerary built in airplane mode survives a reload; totals match the 10 worked examples |
| 3. Book and pay | 11 to 24 Jan | Submit with idempotency; holds; Paystack initialise, return, webhook, verify; instant and on-request flows with timeout and automatic refund; quote path; email receipts; agent booking path through payment links (#119, D34); payments ready for several payers (#104) | Load real partner rates once Build and Operations has them (Gate 1 is 15 Jan) | Concurrency, double-submit, duplicate-webhook and late-payment tests green in Paystack test mode |
| 4. Messages and admin | 25 Jan to 7 Feb | WhatsApp templates and jobs (confirmations, reminders, balances, reviews, partner notices and reconfirm reminders); SMS fallback; admin Today, bookings, quote builder, payout list, monthly CSV, guest export and deletion; Test Lab rounds, reporting, review and the tester payout list (#280 to #282, D64) | Run one booking of each mode end to end on staging; submit templates if not yet approved; sign the first testers' agreements and add them in System → Test Lab | Josh completes each mode without help; messages arrive on WhatsApp and email |
| 5. Harden and go live | 8 to 21 Feb | Real photos and wording; motion and media (#113); GEO: JSON-LD, llms.txt, AI crawlers (#117); AI-referral measurement (#122); structured data and FAQs; Search Console; security pass; slow-3G and airplane checks; Paystack live keys; privacy and terms pages; the first paid full test round; a staging site for testers before live keys (#284) | Live payment, card payment and refund with real cedis; Google Business Profile; Data Protection Commission filing | Go-live checklist in the PRD complete except launch itself |
| Launch week | 22 to 28 Feb | Public launch, click-to-WhatsApp ads, daily fixes | Watch the daily health message; answer guests | Site live and taking paid bookings by 28 Feb |

**Valentine's weekend (13 to 14 February)** falls in slice 5. If live payments work by 11 February, open the Romantic weekend to friends and network as a soft launch; if not, take requests and confirm by WhatsApp without payment, then send a Paystack link once live.

**The order is set by risk.** Payment code (slice 3) is finished five weeks before launch, so it gets five weeks of testing. Accounts with outside approvals (Meta, Paystack, Data Protection Commission) start in slice 1.

## Risks to the date

The biggest risks are outside approvals and Josh's time, not the code. Each has a fallback that keeps 28 February.

| Risk | Effect | Fallback |
| --- | --- | --- |
| The richer experience (D33) and agent work (D34) add to slices 2, 3 and 5 | Slice 2 runs over | Cut in this order: the AI-described trip (#111 stretch), then motion and video (#113), then the v2 page polish (#112); the conversational planner itself and the agent payment-link path stay. The GEO basics are small and stay |
| Josh's time beside his Axmed role | Reviews pile up and slices slip | Slices sized for about 8 to 10 hours of Josh's time each. If one slips, move Graduation and Business trip to the interest list and build quotes as Paystack payment links from admin |
| Paystack live activation for 82Brands is slow | No real payments at launch | Start in slice 1. If not live by 21 Feb, launch with requests only and confirm by WhatsApp; send payment links once live |
| Meta verification or template approval is slow | No WhatsApp messages | Email and SMS carry every message; Josh sends WhatsApp by hand from the admin's ready-made text |
| Partner rates not in writing by mid-January | Themes can't publish | A theme launches with the products that pass; the rest show "on request" |
| Upgrading the starter breaks things | Slice 0 runs over | Stay on the working versions and log the decision; upgrade after launch |
| FloatIQ payment port is harder than expected | Slice 0 runs over | Write a thin Paystack adapter against the same interface; port the rest later |
| Christmas and New Year fall in slices 1 and 2 | Less review time | Those slices have the least money-handling code |
| A double booking or double charge in production | Guest trust and refunds | Concurrency tests in CI; automatic refund on clashes; daily reconciliation |

