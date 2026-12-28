CREATE TABLE "activity_words" (
	"event_id" uuid PRIMARY KEY NOT NULL,
	"booking_id" uuid,
	"about" text,
	"reason" text,
	"error" text
);
--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "messages_sent" jsonb;--> statement-breakpoint
ALTER TABLE "invoice" ADD COLUMN "last_send_result" text;--> statement-breakpoint
CREATE INDEX "activity_words_booking_idx" ON "activity_words" USING btree ("booking_id") WHERE "activity_words"."booking_id" is not null;--> statement-breakpoint
CREATE INDEX "activity_event_actor_idx" ON "activity_event" USING btree ("actor_user_id") WHERE "activity_event"."actor_user_id" is not null;--> statement-breakpoint
CREATE INDEX "activity_event_subject_idx" ON "activity_event" USING btree ("subject_id") WHERE "activity_event"."subject_id" is not null;--> statement-breakpoint
-- #1036, D426: words staff typed are the server's alone: RLS on with no policy, and only the server's role
ALTER TABLE "activity_words" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE ALL ON "activity_words" FROM postgres, anon, authenticated, service_role, rls_client;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "activity_words" TO postgres;
