ALTER TABLE "field_photo" ADD COLUMN "desk_may_read" boolean DEFAULT true NOT NULL;--> statement-breakpoint
-- The ones there already were given while the privacy notice said papers are never sent to an AI (#1104, D489)
UPDATE "field_photo" SET "desk_may_read" = false;--> statement-breakpoint
ALTER TABLE "field_photo" ADD COLUMN "reading" jsonb;--> statement-breakpoint
ALTER TABLE "field_photo" ADD COLUMN "read_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "field_photo" ADD COLUMN "paper" text;--> statement-breakpoint
ALTER TABLE "field_photo" ADD COLUMN "expires_on" date;--> statement-breakpoint
ALTER TABLE "field_photo" ADD COLUMN "confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "field_photo" ADD COLUMN "confirmed_by" uuid;--> statement-breakpoint
ALTER TABLE "field_photo" ADD CONSTRAINT "field_photo_confirmed_by_user_id_fk" FOREIGN KEY ("confirmed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_photo" ADD CONSTRAINT "field_photo_paper_check" CHECK (("field_photo"."paper" is null or "field_photo"."paper" in ('gta_licence', 'boat_registration', 'insurance', 'vehicle_roadworthy', 'food_hygiene', 'other')) and ("field_photo"."kind" <> 'photo' or ("field_photo"."reading" is null and "field_photo"."paper" is null)));--> statement-breakpoint
ALTER TABLE "field_photo" ADD CONSTRAINT "field_photo_confirmed_check" CHECK (("field_photo"."confirmed_at" is null) = ("field_photo"."paper" is null) and ("field_photo"."expires_on" is null or "field_photo"."confirmed_at" is not null));