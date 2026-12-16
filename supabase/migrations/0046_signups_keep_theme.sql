-- #347, D173: give up rather than queue guest reads behind a lock on theme
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
ALTER TABLE "interest_signup" DROP CONSTRAINT "interest_signup_theme_id_theme_id_fk";
--> statement-breakpoint
ALTER TABLE "interest_signup" ADD CONSTRAINT "interest_signup_theme_id_theme_id_fk" FOREIGN KEY ("theme_id") REFERENCES "public"."theme"("id") ON DELETE restrict ON UPDATE no action;