ALTER TABLE "hunt" ALTER COLUMN "group_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "hunt_player" ALTER COLUMN "member_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "hunt" ADD COLUMN "ticket_id" uuid;--> statement-breakpoint
ALTER TABLE "hunt" ADD COLUMN "clips_shared" integer;--> statement-breakpoint
ALTER TABLE "hunt_player" ADD COLUMN "booking_id" uuid;--> statement-breakpoint
ALTER TABLE "hunt_player" ADD COLUMN "first_name" text;--> statement-breakpoint
ALTER TABLE "hunt_player" ADD COLUMN "token_hash" text;--> statement-breakpoint
ALTER TABLE "hunt_player" ADD COLUMN "adult_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "hunt_player" ADD COLUMN "adult_version" text;--> statement-breakpoint
ALTER TABLE "hunt_ticket" ADD COLUMN "prize" text;--> statement-breakpoint
ALTER TABLE "hunt_ticket" ADD COLUMN "going_told_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "hunt_ticket_booking" ADD COLUMN "asked_back_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "hunt" ADD CONSTRAINT "hunt_ticket_id_hunt_ticket_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."hunt_ticket"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hunt_player" ADD CONSTRAINT "hunt_player_booking_id_booking_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "hunt_one_a_ticket" ON "hunt" USING btree ("ticket_id") WHERE "hunt"."ticket_id" is not null;--> statement-breakpoint
CREATE INDEX "hunt_player_booking_idx" ON "hunt_player" USING btree ("booking_id");--> statement-breakpoint
CREATE UNIQUE INDEX "hunt_player_token_unique" ON "hunt_player" USING btree ("token_hash") WHERE "hunt_player"."token_hash" is not null;--> statement-breakpoint
ALTER TABLE "hunt" ADD CONSTRAINT "hunt_for_one_check" CHECK (("hunt"."group_id" is null) <> ("hunt"."ticket_id" is null));--> statement-breakpoint
ALTER TABLE "hunt_player" ADD CONSTRAINT "hunt_player_who_check" CHECK (("hunt_player"."member_id" is null) <> ("hunt_player"."booking_id" is null));--> statement-breakpoint
ALTER TABLE "hunt_player" ADD CONSTRAINT "hunt_player_adult_check" CHECK (("hunt_player"."adult_at" is null) = ("hunt_player"."adult_version" is null) and ("hunt_player"."adult_at" is not null or ("hunt_player"."first_name" is null and "hunt_player"."token_hash" is null and ("hunt_player"."booking_id" is null or "hunt_player"."ready_at" is null))));--> statement-breakpoint
ALTER TABLE "hunt_player" ADD CONSTRAINT "hunt_player_name_check" CHECK ("hunt_player"."first_name" is null or char_length("hunt_player"."first_name") between 1 and 40);