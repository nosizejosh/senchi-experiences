ALTER TABLE "booking" ADD COLUMN "tax_terms" jsonb;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "tax_breakdown" jsonb;--> statement-breakpoint
ALTER TABLE "payout" ADD COLUMN "wht_kind" text;--> statement-breakpoint
ALTER TABLE "payout" ADD COLUMN "wht_rate_bp" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "payout" ADD COLUMN "withheld_pesewas" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "affiliate_earning" ADD COLUMN "margin_parts" jsonb;--> statement-breakpoint
ALTER TABLE "affiliate_earning" ADD COLUMN "wht_rate_bp" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "affiliate_earning" ADD COLUMN "withheld_pesewas" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "gift_card" ADD COLUMN "tax_breakdown" jsonb;--> statement-breakpoint
ALTER TABLE "payout" ADD CONSTRAINT "payout_withheld_check" CHECK ("payout"."withheld_pesewas" >= 0 and "payout"."withheld_pesewas" <= "payout"."amount_pesewas" and "payout"."wht_rate_bp" between 0 and 3000);