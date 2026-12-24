-- The group size that asks for a quote and Today's two windows become a host rule of their own (#674, D295):
-- the platform's values are copied from `rules.booking` to `rules.host-bookings`, and its history with them
-- where one of the three changed. `rules.booking` keeps its copies, unread, so code from before this keeps
-- working. Nothing stored means nothing copied: the defaults are the same numbers. Run once: a second run
-- copies nothing.
INSERT INTO "platform_setting" ("key", "value", "updated_by", "updated_at")
SELECT 'rules.host-bookings', jsonb_strip_nulls(jsonb_build_object('quoteAboveGuests', "value"->'quoteAboveGuests', 'quoteLateHours', "value"->'quoteLateHours', 'balanceAheadDays', "value"->'balanceAheadDays')), "updated_by", "updated_at"
FROM "platform_setting" WHERE "key" = 'rules.booking' AND "value" ?| array['quoteAboveGuests', 'quoteLateHours', 'balanceAheadDays']
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "setting_change" ("id", "key", "before", "after", "reason", "changed_by", "created_at")
SELECT gen_random_uuid(), 'rules.host-bookings',
  CASE WHEN "before" IS NULL THEN NULL ELSE jsonb_strip_nulls(jsonb_build_object('quoteAboveGuests', "before"->'quoteAboveGuests', 'quoteLateHours', "before"->'quoteLateHours', 'balanceAheadDays', "before"->'balanceAheadDays')) END,
  jsonb_strip_nulls(jsonb_build_object('quoteAboveGuests', "after"->'quoteAboveGuests', 'quoteLateHours', "after"->'quoteLateHours', 'balanceAheadDays', "after"->'balanceAheadDays')),
  "reason", "changed_by", "created_at"
FROM "setting_change" WHERE "key" = 'rules.booking'
  AND (coalesce("before"->>'quoteAboveGuests', '10'), coalesce("before"->>'quoteLateHours', '24'), coalesce("before"->>'balanceAheadDays', '7'))
    IS DISTINCT FROM (coalesce("after"->>'quoteAboveGuests', '10'), coalesce("after"->>'quoteLateHours', '24'), coalesce("after"->>'balanceAheadDays', '7'))
  AND NOT EXISTS (SELECT 1 FROM "setting_change" WHERE "key" = 'rules.host-bookings');
