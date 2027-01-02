## 2027-01-02 — A regenerated migration drops the RLS line a chat added by hand

**What happened.** The chain renumbers a branch's migration by regenerating it on the merged history (`scripts/chain/renum.sh`, D424). Drizzle writes only what the schema declares, and our schema does not declare row-level security: chats add `ALTER TABLE … ENABLE ROW LEVEL SECURITY` to the migration file by hand. Twice on 1 and 2 January (the guide's `guide_page` and `guide_wait`, #1426; `ride_car`, #1463) the regenerated file came out without that line, and the table would have shipped open. `tests/unit/schema/rls-coverage.test.ts` catches it at the tip for tables with `organization_id`; the diff the tool prints showed it first.

**What changed.** `renum.sh` now puts back any `ENABLE ROW LEVEL SECURITY` or `CREATE POLICY` statement from the original file that the regenerated one lacks, and says so ("kept by hand: …"). The Site chat still reads the diff the tool prints: a statement in the old file and not in the new one is a question, never noise.

**Rule.** A migration written by hand is data the schema does not know: every tool that regenerates one must carry such lines over, and the chain's tip runs the whole unit suite before anyone merges.
