-- Ask Help's settings move onto D268's pattern (#670, D275): `help.ask` is
-- copied to `rules.ask_help`, with its on/off flags as the choices "on" and
-- "off", and its history copied under the new key. Nothing is dropped or
-- changed, so code that still reads `help.ask` keeps working. Run once: a
-- second run copies nothing (the key exists, and so does its history).
INSERT INTO "platform_setting" ("key", "value", "updated_by", "updated_at")
SELECT 'rules.ask_help',
  jsonb_strip_nulls(("value" - 'testers' - 'hosts' - 'partners') || jsonb_build_object(
    'testers', CASE "value"->'testers' WHEN 'true'::jsonb THEN 'on' WHEN 'false'::jsonb THEN 'off' END,
    'hosts', CASE "value"->'hosts' WHEN 'true'::jsonb THEN 'on' WHEN 'false'::jsonb THEN 'off' END,
    'partners', CASE "value"->'partners' WHEN 'true'::jsonb THEN 'on' WHEN 'false'::jsonb THEN 'off' END)),
  "updated_by", "updated_at"
FROM "platform_setting" WHERE "key" = 'help.ask'
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "setting_change" ("id", "key", "before", "after", "reason", "changed_by", "created_at")
SELECT gen_random_uuid(), 'rules.ask_help',
  CASE WHEN "before" IS NULL THEN NULL ELSE jsonb_strip_nulls(("before" - 'testers' - 'hosts' - 'partners') || jsonb_build_object(
    'testers', CASE "before"->'testers' WHEN 'true'::jsonb THEN 'on' WHEN 'false'::jsonb THEN 'off' END,
    'hosts', CASE "before"->'hosts' WHEN 'true'::jsonb THEN 'on' WHEN 'false'::jsonb THEN 'off' END,
    'partners', CASE "before"->'partners' WHEN 'true'::jsonb THEN 'on' WHEN 'false'::jsonb THEN 'off' END)) END,
  jsonb_strip_nulls(("after" - 'testers' - 'hosts' - 'partners') || jsonb_build_object(
    'testers', CASE "after"->'testers' WHEN 'true'::jsonb THEN 'on' WHEN 'false'::jsonb THEN 'off' END,
    'hosts', CASE "after"->'hosts' WHEN 'true'::jsonb THEN 'on' WHEN 'false'::jsonb THEN 'off' END,
    'partners', CASE "after"->'partners' WHEN 'true'::jsonb THEN 'on' WHEN 'false'::jsonb THEN 'off' END)),
  "reason", "changed_by", "created_at"
FROM "setting_change" WHERE "key" = 'help.ask'
  AND NOT EXISTS (SELECT 1 FROM "setting_change" WHERE "key" = 'rules.ask_help');
