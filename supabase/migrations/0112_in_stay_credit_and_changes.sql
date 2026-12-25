-- In-stay orders on a company's credit (#723, D336), and guests moving or cancelling their own (#724, D338). Adds only.
ALTER TABLE "stay_order" ADD COLUMN "on_credit" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "stay_order" ADD COLUMN "change_hours" smallint;--> statement-breakpoint
ALTER TABLE "stay_order_item" ADD COLUMN "guest_cancelled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "stay_order_item" ADD COLUMN "moved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "stay_order" ADD CONSTRAINT "stay_order_credit_check" CHECK (not "stay_order"."on_credit" or "stay_order"."applied_payment_id" = "stay_order"."id");--> statement-breakpoint
ALTER TABLE "stay_order" ADD CONSTRAINT "stay_order_change_hours_check" CHECK ("stay_order"."change_hours" is null or "stay_order"."change_hours" between 0 and 72);--> statement-breakpoint
ALTER TABLE "stay_order_item" ADD CONSTRAINT "stay_order_item_guest_cancel_check" CHECK ("stay_order_item"."guest_cancelled_at" is null or "stay_order_item"."status" = 'cant');