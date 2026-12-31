CREATE TABLE "trip_rating" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"stars" smallint NOT NULL,
	"words" text,
	"words_state" text DEFAULT 'none' NOT NULL,
	"private_reason" text,
	"words_at" timestamp with time zone,
	"read_by" uuid,
	"read_at" timestamp with time zone,
	"left_out_at" timestamp with time zone,
	"left_out_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trip_rating_once" UNIQUE("booking_id","product_id"),
	CONSTRAINT "trip_rating_stars_check" CHECK ("trip_rating"."stars" between 1 and 5),
	CONSTRAINT "trip_rating_words_check" CHECK (("trip_rating"."words_state" = 'none') = ("trip_rating"."words" is null) and coalesce(char_length("trip_rating"."words"), 0) <= 400 and "trip_rating"."words_state" in ('none', 'waiting', 'shown', 'private')),
	CONSTRAINT "trip_rating_private_check" CHECK (("trip_rating"."words_state" = 'private') = ("trip_rating"."private_reason" is not null) and ("trip_rating"."private_reason" is null or "trip_rating"."private_reason" in ('names_someone', 'abusive', 'not_about_it'))),
	CONSTRAINT "trip_rating_left_out_check" CHECK (("trip_rating"."left_out_at" is null) = ("trip_rating"."left_out_reason" is null))
);
--> statement-breakpoint
ALTER TABLE "trip_rating" ADD CONSTRAINT "trip_rating_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_rating" ADD CONSTRAINT "trip_rating_read_by_user_id_fk" FOREIGN KEY ("read_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_rating" ADD CONSTRAINT "trip_rating_booking_same_org_fk" FOREIGN KEY ("booking_id","organization_id") REFERENCES "public"."booking"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_rating" ADD CONSTRAINT "trip_rating_product_same_org_fk" FOREIGN KEY ("product_id","organization_id") REFERENCES "public"."product"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "trip_rating_product_idx" ON "trip_rating" USING btree ("product_id","created_at");--> statement-breakpoint
CREATE INDEX "trip_rating_waiting_idx" ON "trip_rating" USING btree ("organization_id") WHERE "trip_rating"."words_state" = 'waiting';--> statement-breakpoint
-- #742, D334: ratings from guests who went. The host's members read; the server writes (D24)
ALTER TABLE "trip_rating" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "trip_rating_select_member" ON "trip_rating" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "trip_rating" TO postgres;--> statement-breakpoint
GRANT SELECT ON "trip_rating" TO authenticated;
