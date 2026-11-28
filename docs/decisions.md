# Architecture Decisions

Decisions made during slice 0 that differ from or clarify the planning docs.

---

## D-001 — pg-boss runs on Postgres, not Redis

**What the planning docs say**: `NUXT_REDIS_URL | Redis (pg-boss job queue)` (CLAUDE.md config table).

**What we built**: pg-boss 12.x uses `NUXT_DATABASE_URL` (Postgres) exclusively. It creates its own `pgboss` schema in the same Supabase database as Drizzle. Redis (ioredis) is used only for session caching and falls back gracefully to in-memory when `NUXT_REDIS_URL` is not set.

**Why**: Eliminating a Redis hard dependency simplifies the Railway deploy (one fewer service) and keeps the job queue durable without an extra managed Redis instance for Phase 0 scale.

**Impact**: CLAUDE.md config table updated to reflect `NUXT_REDIS_URL | Redis (session cache)`.

---

## D-002 — WhatsApp messaging: Meta Cloud API, not CDP Twilio

**What the CDP has**: `TwilioWhatsAppChannel.ts` — sends via Twilio REST API with `whatsapp:` prefix routing. Free-form/session messages only; no HSM template support.

**What Senchi needs**: WhatsApp Cloud API (Meta direct) for HSM templates, which are required for outbound booking confirmations sent to users who have not initiated a message within the past 24 hours.

**Why not port CDP**: CDP uses BullMQ + Redis; Senchi uses pg-boss + Postgres. CDP's Twilio implementation cannot send HSM templates. The CDP webhook handler has a known signature-verification bug (uses `URL + rawBody` instead of sorted form params for HMAC-SHA1). None of these pieces transfer cleanly.

**Decision**: Build `layers/messaging` from scratch with Meta WhatsApp Cloud API. HSM template IDs are stored in app config; template sending is a pg-boss job queued after booking state advances to `confirmed`.

**Timeline**: Planned for slice 2 (after booking form is functional).

---

## D-003 — Single-process Railway deployment

**Rationale**: One Railway service runs both the Nuxt HTTP server and the pg-boss worker in a single `node .output/server/index.mjs` process. pg-boss starts in a Nitro server plugin (`server/plugins/pgboss.ts`) and is guarded by `NUXT_DATABASE_URL` being set.

**Trade-off**: A single process means the worker shares CPU and memory with the HTTP server. At Phase 0 job volumes (< 100 jobs/day) this is not a concern. If job load grows, pg-boss can be moved to a separate Railway service pointing at the same Postgres database.

---

## D-004 — `npm ci --legacy-peer-deps` required

**Cause**: nuxt 4.7+ has a peer dep on `rolldown ~1.2.1` that conflicts with npm's strict resolution. This affects all install and CI commands.

**All `npm install` commands** in this project must use `--legacy-peer-deps`.  
**CI workflow** (`ci.yml`) already includes this flag.

---

## D-005 — `public.subscription` table is present but unused in Phase 0

**Origin**: Inherited from NuxtLayersStarter's billing layer migrations. The billing layer itself was removed, but the migration file `0004_*.sql` that creates the `subscription` table was retained to avoid rewriting migration history.

**Impact**: The table exists in Supabase but nothing reads or writes it. It will be repurposed or dropped in a future slice when billing is re-introduced.
