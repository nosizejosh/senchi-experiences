ALTER TABLE "payout" ALTER COLUMN "partner_organization_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "payout" ADD COLUMN "affiliate_id" uuid;--> statement-breakpoint
ALTER TABLE "affiliate_earning" ADD COLUMN "payout_id" uuid;--> statement-breakpoint
ALTER TABLE "payout" ADD CONSTRAINT "payout_affiliate_id_affiliate_id_fk" FOREIGN KEY ("affiliate_id") REFERENCES "public"."affiliate"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affiliate_earning" ADD CONSTRAINT "affiliate_earning_payout_id_payout_id_fk" FOREIGN KEY ("payout_id") REFERENCES "public"."payout"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "payout_affiliate_open_idx" ON "payout" USING btree ("organization_id","affiliate_id") WHERE "payout"."status" = 'owed' and "payout"."affiliate_id" is not null;--> statement-breakpoint
CREATE INDEX "affiliate_earning_payout_idx" ON "affiliate_earning" USING btree ("payout_id");--> statement-breakpoint
ALTER TABLE "payout" ADD CONSTRAINT "payout_payee_check" CHECK (("payout"."partner_organization_id" is null) <> ("payout"."affiliate_id" is null));