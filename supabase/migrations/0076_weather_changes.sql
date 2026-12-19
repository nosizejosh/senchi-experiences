CREATE TABLE "weather_change" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"line_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'asked' NOT NULL,
	"ended_reason" text,
	"from_date" date NOT NULL,
	"from_time" text NOT NULL,
	"to_date" date NOT NULL,
	"to_time" text NOT NULL,
	"to_day" smallint NOT NULL,
	"extra_night" boolean DEFAULT false NOT NULL,
	"stay_line_id" uuid,
	"swap_product_id" uuid,
	"swap_product_slug" text,
	"swap_label" text,
	"quantity" integer NOT NULL,
	"added_pesewas" integer NOT NULL,
	"refund_pesewas" integer DEFAULT 0 NOT NULL,
	"difference_pesewas" integer NOT NULL,
	"total_before_pesewas" integer NOT NULL,
	"total_after_pesewas" integer NOT NULL,
	"pay_pesewas" integer DEFAULT 0 NOT NULL,
	"back_pesewas" integer DEFAULT 0 NOT NULL,
	"priced" jsonb NOT NULL,
	"suppliers" jsonb NOT NULL,
	"asked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"notified_at" timestamp with time zone,
	"answered_at" timestamp with time zone,
	"hold_until" timestamp with time zone,
	"applied_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"applied_payment_id" uuid,
	"refund_sent_at" timestamp with time zone,
	"refund_sent_by" uuid,
	"events" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"told" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "weather_change_kind_check" CHECK ("weather_change"."kind" in ('next_day', 'swap')),
	CONSTRAINT "weather_change_status_check" CHECK ("weather_change"."status" in ('asked', 'declined', 'held', 'applied', 'ended')),
	CONSTRAINT "weather_change_ended_check" CHECK ("weather_change"."ended_reason" is null or "weather_change"."ended_reason" in ('unpaid', 'full', 'booking_ended', 'day_started')),
	CONSTRAINT "weather_change_time_check" CHECK ("weather_change"."from_time" ~ '^[0-2][0-9]:[0-5][0-9]$' and "weather_change"."to_time" ~ '^[0-2][0-9]:[0-5][0-9]$'),
	CONSTRAINT "weather_change_swap_check" CHECK (("weather_change"."kind" = 'swap') = ("weather_change"."swap_product_id" is not null) and ("weather_change"."extra_night" = ("weather_change"."stay_line_id" is not null)) and not ("weather_change"."kind" = 'swap' and "weather_change"."extra_night")),
	CONSTRAINT "weather_change_money_check" CHECK ("weather_change"."added_pesewas" >= 0 and "weather_change"."refund_pesewas" >= 0 and "weather_change"."pay_pesewas" >= 0 and "weather_change"."back_pesewas" >= 0 and not ("weather_change"."pay_pesewas" > 0 and "weather_change"."back_pesewas" > 0) and "weather_change"."quantity" > 0)
);
--> statement-breakpoint
ALTER TABLE "booking_line" ADD COLUMN "swapped_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "hold" ADD COLUMN "weather_change_id" uuid;--> statement-breakpoint
ALTER TABLE "payment" ADD COLUMN "weather_change_id" uuid;--> statement-breakpoint
ALTER TABLE "weather_change" ADD CONSTRAINT "weather_change_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "weather_change" ADD CONSTRAINT "weather_change_refund_sent_by_user_id_fk" FOREIGN KEY ("refund_sent_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "weather_change" ADD CONSTRAINT "weather_change_booking_same_org_fk" FOREIGN KEY ("booking_id","organization_id") REFERENCES "public"."booking"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "weather_change" ADD CONSTRAINT "weather_change_line_same_org_fk" FOREIGN KEY ("line_id","organization_id") REFERENCES "public"."booking_line"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "weather_change_booking_idx" ON "weather_change" USING btree ("booking_id");--> statement-breakpoint
CREATE UNIQUE INDEX "weather_change_open_line_idx" ON "weather_change" USING btree ("line_id") WHERE "weather_change"."status" in ('asked', 'held');--> statement-breakpoint
CREATE INDEX "weather_change_held_idx" ON "weather_change" USING btree ("hold_until") WHERE "weather_change"."status" = 'held';--> statement-breakpoint
-- Weather changes belong to the booking's host (D24): its members read them; only the server writes (#590, D261)
ALTER TABLE "weather_change" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "weather_change_select_member" ON "weather_change" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "weather_change" TO postgres;--> statement-breakpoint
GRANT SELECT ON "weather_change" TO authenticated;
