CREATE TABLE "receipt" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"subject_id" uuid NOT NULL,
	"channel" text DEFAULT 'email' NOT NULL,
	"status" text DEFAULT 'sending' NOT NULL,
	"provider_id" text,
	"error" text,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "receipt_subject_channel_unique" UNIQUE("kind","subject_id","channel"),
	CONSTRAINT "receipt_kind_check" CHECK ("receipt"."kind" in ('payment', 'refund')),
	CONSTRAINT "receipt_channel_check" CHECK ("receipt"."channel" in ('email', 'sms')),
	CONSTRAINT "receipt_status_check" CHECK ("receipt"."status" in ('sending', 'sent', 'held', 'no_address', 'not_configured', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "receipt" ADD CONSTRAINT "receipt_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipt" ADD CONSTRAINT "receipt_booking_same_org_fk" FOREIGN KEY ("booking_id","organization_id") REFERENCES "public"."booking"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "receipt_booking_idx" ON "receipt" USING btree ("booking_id");--> statement-breakpoint
ALTER TABLE "receipt" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "receipt_select_member" ON "receipt" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "receipt" TO postgres;--> statement-breakpoint
GRANT SELECT ON "receipt" TO authenticated;
