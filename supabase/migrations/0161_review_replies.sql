CREATE TABLE "review_reply" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"about" timestamp with time zone NOT NULL,
	"message" text,
	"status" text DEFAULT 'written' NOT NULL,
	"approval_id" uuid,
	"ready_by" uuid,
	"ready_at" timestamp with time zone,
	"sent_by" uuid,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "review_reply_status_check" CHECK ("review_reply"."status" in ('written', 'ready', 'sent', 'dropped')),
	CONSTRAINT "review_reply_sent_check" CHECK (("review_reply"."status" = 'sent') = ("review_reply"."sent_at" is not null)),
	CONSTRAINT "review_reply_message_check" CHECK (coalesce(char_length("review_reply"."message"), 0) <= 1500 and ("review_reply"."status" not in ('written', 'ready') or "review_reply"."message" is not null))
);
--> statement-breakpoint
ALTER TABLE "review_reply" ADD CONSTRAINT "review_reply_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_reply" ADD CONSTRAINT "review_reply_approval_id_approval_id_fk" FOREIGN KEY ("approval_id") REFERENCES "public"."approval"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_reply" ADD CONSTRAINT "review_reply_ready_by_user_id_fk" FOREIGN KEY ("ready_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_reply" ADD CONSTRAINT "review_reply_sent_by_user_id_fk" FOREIGN KEY ("sent_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_reply" ADD CONSTRAINT "review_reply_booking_same_org_fk" FOREIGN KEY ("booking_id","organization_id") REFERENCES "public"."booking"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "review_reply_live_idx" ON "review_reply" USING btree ("booking_id") WHERE "review_reply"."status" in ('written', 'ready');--> statement-breakpoint
CREATE INDEX "review_reply_booking_idx" ON "review_reply" USING btree ("booking_id","about");--> statement-breakpoint
CREATE INDEX "review_reply_org_idx" ON "review_reply" USING btree ("organization_id");--> statement-breakpoint
-- #1098, D492: replies to what guests wrote. The host's members read; the server writes (D24)
ALTER TABLE "review_reply" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "review_reply_select_member" ON "review_reply" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "review_reply" TO postgres;--> statement-breakpoint
GRANT SELECT ON "review_reply" TO authenticated;
