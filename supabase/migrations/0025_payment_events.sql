CREATE TABLE "payment_event" (
	"id" uuid PRIMARY KEY NOT NULL,
	"provider" text DEFAULT 'paystack' NOT NULL,
	"event_key" text NOT NULL,
	"event_type" text NOT NULL,
	"reference" text,
	"amount_pesewas" integer,
	"currency" text,
	"provider_status" text,
	"data" jsonb NOT NULL,
	"state" text DEFAULT 'received' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"note" text,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	CONSTRAINT "payment_event_event_key_unique" UNIQUE("event_key"),
	CONSTRAINT "payment_event_state_check" CHECK ("payment_event"."state" in ('received', 'processed', 'ignored', 'failed'))
);
--> statement-breakpoint
CREATE INDEX "payment_event_state_idx" ON "payment_event" USING btree ("state","received_at");--> statement-breakpoint
CREATE INDEX "payment_event_reference_idx" ON "payment_event" USING btree ("reference");--> statement-breakpoint
-- Platform table: references and amounts only; only the server reads it
ALTER TABLE "payment_event" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "payment_event" TO postgres;
