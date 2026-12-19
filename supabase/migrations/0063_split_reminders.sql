CREATE TABLE "payer_reminder" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"payer_id" uuid NOT NULL,
	"round" text NOT NULL,
	"channel" text NOT NULL,
	"status" text DEFAULT 'sending' NOT NULL,
	"provider_id" text,
	"error" text,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payer_reminder_round_channel_unique" UNIQUE("payer_id","round","channel"),
	CONSTRAINT "payer_reminder_round_check" CHECK ("payer_reminder"."round" ~ '^(start|last|balance7|balance1|nudge:[0-9]{1,4})$'),
	CONSTRAINT "payer_reminder_channel_check" CHECK ("payer_reminder"."channel" in ('email', 'sms')),
	CONSTRAINT "payer_reminder_status_check" CHECK ("payer_reminder"."status" in ('sending', 'sent', 'held', 'no_address', 'not_configured', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "group_plan" ADD COLUMN "show_amounts" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "payer_reminder" ADD CONSTRAINT "payer_reminder_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payer_reminder" ADD CONSTRAINT "payer_reminder_payer_id_booking_payer_id_fk" FOREIGN KEY ("payer_id") REFERENCES "public"."booking_payer"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payer_reminder" ADD CONSTRAINT "payer_reminder_booking_same_org_fk" FOREIGN KEY ("booking_id","organization_id") REFERENCES "public"."booking"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payer_reminder_booking_idx" ON "payer_reminder" USING btree ("booking_id");--> statement-breakpoint
ALTER TABLE "payer_reminder" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "payer_reminder_select_member" ON "payer_reminder" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "payer_reminder" TO postgres;--> statement-breakpoint
GRANT SELECT ON "payer_reminder" TO authenticated;
