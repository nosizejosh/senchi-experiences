CREATE TABLE "activity_event" (
	"id" uuid PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"level" text NOT NULL,
	"kind" text NOT NULL,
	"organization_id" uuid,
	"supplier_organization_id" uuid,
	"actor_kind" text NOT NULL,
	"actor_user_id" uuid,
	"actor_organization_id" uuid,
	"actor_ref" text,
	"action" text NOT NULL,
	"outcome" text DEFAULT 'success' NOT NULL,
	"subject_type" text,
	"subject_id" text,
	"change" jsonb,
	"facts" jsonb,
	"booking_id" uuid,
	"booking_code" text,
	"payment_reference" text,
	"request_id" uuid,
	"job_run_id" uuid,
	"webhook_event_id" uuid,
	"audit_id" integer,
	CONSTRAINT "activity_event_level_check" CHECK ("activity_event"."level" in ('tenant', 'platform')),
	CONSTRAINT "activity_event_tenant_check" CHECK ("activity_event"."level" = 'platform' or "activity_event"."organization_id" is not null),
	CONSTRAINT "activity_event_kind_check" CHECK ("activity_event"."kind" in ('booking', 'money', 'partner', 'message', 'product', 'settings', 'team', 'access', 'system')),
	CONSTRAINT "activity_event_actor_check" CHECK ("activity_event"."actor_kind" in ('user', 'partner', 'guest', 'agent', 'job', 'system')),
	CONSTRAINT "activity_event_outcome_check" CHECK ("activity_event"."outcome" in ('success', 'failure', 'pending', 'held'))
);
--> statement-breakpoint
CREATE INDEX "activity_event_booking_idx" ON "activity_event" USING btree ("booking_id","at") WHERE "activity_event"."booking_id" is not null;--> statement-breakpoint
CREATE INDEX "activity_event_organization_idx" ON "activity_event" USING btree ("organization_id","at") WHERE "activity_event"."organization_id" is not null;--> statement-breakpoint
CREATE INDEX "activity_event_supplier_idx" ON "activity_event" USING btree ("supplier_organization_id","at") WHERE "activity_event"."supplier_organization_id" is not null;--> statement-breakpoint
CREATE INDEX "activity_event_payment_idx" ON "activity_event" USING btree ("payment_reference") WHERE "activity_event"."payment_reference" is not null;--> statement-breakpoint
CREATE INDEX "activity_event_request_idx" ON "activity_event" USING btree ("request_id") WHERE "activity_event"."request_id" is not null;--> statement-breakpoint
CREATE INDEX "activity_event_audit_idx" ON "activity_event" USING btree ("audit_id") WHERE "activity_event"."audit_id" is not null;--> statement-breakpoint
CREATE INDEX "activity_event_at_idx" ON "activity_event" USING btree ("at");--> statement-breakpoint
-- #990, D402: only the server writes and, until the Activity pages (#991), only the server reads it: RLS on with no policy
ALTER TABLE "activity_event" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "activity_event" TO postgres;
