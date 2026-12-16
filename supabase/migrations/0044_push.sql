CREATE TABLE "push_reminder" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"due_on" date NOT NULL,
	"status" text DEFAULT 'sending' NOT NULL,
	"sent" integer DEFAULT 0 NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "push_reminder_booking_kind_due_unique" UNIQUE("booking_id","kind","due_on"),
	CONSTRAINT "push_reminder_kind_check" CHECK ("push_reminder"."kind" in ('trip', 'balance')),
	CONSTRAINT "push_reminder_status_check" CHECK ("push_reminder"."status" in ('sending', 'sent', 'held', 'none', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "push_subscription" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"endpoint" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"ended_at" timestamp with time zone,
	"ended_why" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "push_subscription_booking_endpoint_unique" UNIQUE("booking_id","endpoint"),
	CONSTRAINT "push_subscription_ended_why_check" CHECK ("push_subscription"."ended_why" is null or "push_subscription"."ended_why" in ('gone', 'off', 'forgotten'))
);
--> statement-breakpoint
ALTER TABLE "push_reminder" ADD CONSTRAINT "push_reminder_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_reminder" ADD CONSTRAINT "push_reminder_booking_same_org_fk" FOREIGN KEY ("booking_id","organization_id") REFERENCES "public"."booking"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_subscription" ADD CONSTRAINT "push_subscription_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_subscription" ADD CONSTRAINT "push_subscription_booking_same_org_fk" FOREIGN KEY ("booking_id","organization_id") REFERENCES "public"."booking"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "push_subscription_booking_idx" ON "push_subscription" USING btree ("booking_id");--> statement-breakpoint
ALTER TABLE "push_subscription" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "push_subscription" TO postgres;--> statement-breakpoint
ALTER TABLE "push_reminder" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "push_reminder_select_member" ON "push_reminder" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "push_reminder" TO postgres;--> statement-breakpoint
GRANT SELECT ON "push_reminder" TO authenticated;
