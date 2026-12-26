-- Bookings put back to booked by a weather change or a new date although everything was paid (#918, D391).
-- Money given back as a goodwill is not asked for again (D360), so checkout has nothing to charge on them,
-- yet they read "left to pay" and the guest can't order from the flat. Paid again, by checkout's own sum
-- (`paidForTrip()`): payments for the trip before refunds, without those held or that were never the
-- booking's (nor one of those Paystack refused to send back: a person looks), less what cheaper weather changes gave back. Not on a company's credit, where a refund is owed
-- again (D342), nor paid in shares. Changes nothing else, and running it again finds nothing.
WITH "again" AS (
  UPDATE "booking" b SET "status" = 'paid', "updated_at" = now()
  FROM (SELECT "id", "status" FROM "booking") was
  WHERE was."id" = b."id" AND b."status" IN ('confirmed', 'balance_due') AND b."on_credit_at" IS NULL AND b."split" IS NULL AND b."total_pesewas" > 0
    AND EXISTS (SELECT 1 FROM "payment" p WHERE p."booking_id" = b."id" AND p."status" = 'success' AND p."stay_order_id" IS NULL)
    AND (SELECT coalesce(sum(p."amount_pesewas"), 0) FROM "payment" p
         WHERE p."booking_id" = b."id" AND p."status" = 'success' AND p."stay_order_id" IS NULL AND p."refund_held_at" IS NULL
           AND (SELECT coalesce(sum(r."amount_pesewas"), 0) FROM "payment_refund" r WHERE r."payment_id" = p."id" AND r."reason" IN ('late_payment', 'overpaid')) < p."amount_pesewas")
      - (SELECT coalesce(sum(w."back_pesewas"), 0) FROM "weather_change" w WHERE w."booking_id" = b."id" AND w."status" = 'applied' AND w."backs" IS NULL)
      >= b."total_pesewas" - b."in_stay_pesewas"
  RETURNING b."code", was."status" AS "from_status"
)
INSERT INTO "audit_log" ("category", "action", "target_type", "target_id", "status", "details", "created_at")
SELECT 'booking', 'booking.paid', 'booking', "code", 'success', json_build_object('from', "from_status", 'by', 'nothing left to pay (#918)')::text, now() FROM "again";
