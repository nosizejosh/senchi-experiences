ALTER TABLE "booking_line" DROP CONSTRAINT "booking_line_status_check";--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "quote_valid_until" date;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "quote_note" text;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "quoted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "quoted_by" uuid;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_quoted_by_user_id_fk" FOREIGN KEY ("quoted_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_quoted_check" CHECK ("booking"."status" <> 'quoted' or ("booking"."quote_valid_until" is not null and "booking"."total_pesewas" is not null and "booking"."deposit_pesewas" is not null));--> statement-breakpoint
ALTER TABLE "booking_line" ADD CONSTRAINT "booking_line_status_check" CHECK ("booking_line"."status" in ('held', 'requested', 'to_price', 'quoted', 'accepted', 'declined', 'cancelled'));