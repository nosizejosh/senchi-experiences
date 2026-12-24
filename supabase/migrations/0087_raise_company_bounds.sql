-- #687, D295: wider checks only (every row already passes them); give up rather than queue reads behind a lock
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
ALTER TABLE "corporate_account" DROP CONSTRAINT "corporate_account_allowance_check";--> statement-breakpoint
ALTER TABLE "corporate_account" DROP CONSTRAINT "corporate_account_credit_check";--> statement-breakpoint
ALTER TABLE "rate_card" DROP CONSTRAINT "rate_card_dates_check";--> statement-breakpoint
ALTER TABLE "corporate_account" ADD CONSTRAINT "corporate_account_allowance_check" CHECK ("corporate_account"."default_allowance_pesewas" is null or "corporate_account"."default_allowance_pesewas" between 100 and 1000000000);--> statement-breakpoint
ALTER TABLE "corporate_account" ADD CONSTRAINT "corporate_account_credit_check" CHECK (("corporate_account"."credit_days" is null) = ("corporate_account"."credit_limit_pesewas" is null) and ("corporate_account"."credit_days" is null or "corporate_account"."credit_days" between 1 and 120) and ("corporate_account"."credit_limit_pesewas" is null or "corporate_account"."credit_limit_pesewas" between 100 and 1000000000));--> statement-breakpoint
ALTER TABLE "rate_card" ADD CONSTRAINT "rate_card_dates_check" CHECK ("rate_card"."valid_to" >= "rate_card"."valid_from" and "rate_card"."valid_to" - "rate_card"."valid_from" <= 730);