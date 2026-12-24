-- A partner's own time to answer (#677, D280). `confirmation_window_hours` was
-- shown and saved but read by nothing. Its default (4) means nobody chose a
-- time, so those follow the host's window (null); a number someone typed is
-- kept as the partner's own, up to the 12 hours the rule allows (D271).
ALTER TABLE "partnership" ADD COLUMN "answer_hours" integer;--> statement-breakpoint
UPDATE "partnership" SET "answer_hours" = LEAST("confirmation_window_hours", 12) WHERE "confirmation_window_hours" <> 4 AND "answer_hours" IS NULL;
--> statement-breakpoint
INSERT INTO "setting_change" ("id", "key", "before", "after", "reason", "created_at")
SELECT gen_random_uuid(), 'partnership.answer_hours@' || "id", '{"hours": null}'::jsonb, jsonb_build_object('hours', "answer_hours"),
  'Carried over from "Confirm requests within (hours)", which was saved but not used until now', now()
FROM "partnership" WHERE "answer_hours" IS NOT NULL;
