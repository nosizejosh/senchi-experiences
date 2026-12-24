ALTER TABLE "bank_transfer" ADD COLUMN "direction" text DEFAULT 'in' NOT NULL;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "cancel_charge_pesewas" integer;--> statement-breakpoint
ALTER TABLE "bank_transfer" ADD CONSTRAINT "bank_transfer_direction_check" CHECK ("bank_transfer"."direction" in ('in', 'out'));--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_cancel_charge_check" CHECK ("booking"."cancel_charge_pesewas" is null or ("booking"."cancel_charge_pesewas" >= 0 and "booking"."on_credit_at" is not null and "booking"."status" in ('cancelled', 'refunded')));