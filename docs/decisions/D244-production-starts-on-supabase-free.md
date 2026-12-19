## 2026-12-19 — D244: Production starts on Supabase's free plan, with a nightly encrypted backup; Pro when real bookings become regular
- **Decision:**
  - Production keeps its own Railway environment (deploys `master`) and its own database, as D132 says. Testers' accounts and test data never share a database with real guests, and a live Paystack key still works only there.
  - Its database starts as a second Supabase project on the **free plan**, in its own free organisation `82Brands production`, instead of Supabase Pro (US$25 a month, about GH₵320). Production then costs only its Railway service, about US$6 to 8 (GH₵75 to 100) a month.
  - The free plan keeps no backups, so a nightly encrypted backup (#579) must be running before production holds a real guest or payment (step G).
  - **Switch that organisation to Pro** when the first of these comes: real paid bookings reach about 10 in a month, the database passes 400 MB of its 500 MB, or Finance asks for it. The switch is one click in Supabase's billing and keeps the data.
- **Why:** Josh, 19 Dec 2026: the first months are mostly testing, then a few real customers, so traffic will be low. The free plan's limits (500 MB, pausing after a week with no database activity) don't bite: the background worker keeps the project awake, as it does staging's. Its one real gap is backups, which #579 covers.
- **Replaces:** D132's Supabase Pro from the start for production (`docs/code/42-production.md`, step B and the running cost).
