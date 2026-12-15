CREATE TABLE "promo_code" (
	"id" uuid PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"label" text NOT NULL,
	"amounts" jsonb NOT NULL,
	"max_uses" integer NOT NULL,
	"starts_on" date,
	"ends_on" date,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "promo_code_code_unique" UNIQUE("code"),
	CONSTRAINT "promo_code_code_check" CHECK ("promo_code"."code" ~ '^[A-Z0-9]{3,24}$'),
	CONSTRAINT "promo_code_max_uses_check" CHECK ("promo_code"."max_uses" >= 0)
);
--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "promo_code" text;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "discount_pesewas" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "source" text;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "medium" text;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "campaign" text;--> statement-breakpoint
CREATE INDEX "booking_promo_idx" ON "booking" USING btree ("promo_code") WHERE "booking"."promo_code" is not null;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_discount_check" CHECK ("booking"."discount_pesewas" >= 0 and ("booking"."discount_pesewas" = 0 or "booking"."promo_code" is not null));--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_attribution_check" CHECK (coalesce("booking"."source", '') ~ '^[a-z0-9._-]{0,60}$' and coalesce("booking"."medium", '') ~ '^[a-z0-9._-]{0,60}$' and coalesce("booking"."campaign", '') ~ '^[a-z0-9._-]{0,60}$');--> statement-breakpoint
ALTER TABLE "promo_code" ENABLE ROW LEVEL SECURITY;
