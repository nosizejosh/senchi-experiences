ALTER TABLE "theme" ADD COLUMN "start_day" integer DEFAULT 6 NOT NULL;--> statement-breakpoint
ALTER TABLE "theme" ADD CONSTRAINT "theme_start_day_check" CHECK ("theme"."start_day" between 0 and 6);--> statement-breakpoint
-- Each occasion takes the first day System → Planner has for it now (#679, D296): its own field for the
-- three it named, "every other occasion" for the rest; the numbers those fields defaulted to where nobody
-- changed them. The old fields stay in the stored setting, unread. Run once, by its place in the journal.
UPDATE "theme" t SET "start_day" = CASE t."slug"
    WHEN 'business-trip' THEN CASE WHEN s.v->>'businessTripStart' ~ '^[0-6]$' THEN (s.v->>'businessTripStart')::int ELSE 2 END
    WHEN 'romantic-weekend' THEN CASE WHEN s.v->>'romanticWeekendStart' ~ '^[0-6]$' THEN (s.v->>'romanticWeekendStart')::int ELSE 5 END
    WHEN 'funeral-weekend' THEN CASE WHEN s.v->>'funeralWeekendStart' ~ '^[0-6]$' THEN (s.v->>'funeralWeekendStart')::int ELSE 5 END
    ELSE CASE WHEN s.v->>'otherStart' ~ '^[0-6]$' THEN (s.v->>'otherStart')::int ELSE 6 END
  END
FROM (SELECT (SELECT "value" FROM "platform_setting" WHERE "key" = 'rules.planner') AS v) s;
