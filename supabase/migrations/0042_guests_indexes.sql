CREATE INDEX "booking_organization_idx" ON "booking" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "payment_refund_booking_idx" ON "payment_refund" USING btree ("booking_id");