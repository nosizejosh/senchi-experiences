CREATE TABLE "booking_note" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"author_id" uuid,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "booking_note_body_check" CHECK (char_length("booking_note"."body") between 1 and 1000)
);
--> statement-breakpoint
ALTER TABLE "booking_note" ADD CONSTRAINT "booking_note_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_note" ADD CONSTRAINT "booking_note_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_note" ADD CONSTRAINT "booking_note_booking_same_org_fk" FOREIGN KEY ("booking_id","organization_id") REFERENCES "public"."booking"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "booking_note_booking_idx" ON "booking_note" USING btree ("booking_id","created_at");--> statement-breakpoint
ALTER TABLE "booking_note" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "booking_note_select_member" ON "booking_note" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "booking_note" TO postgres;--> statement-breakpoint
GRANT SELECT ON "booking_note" TO authenticated;
