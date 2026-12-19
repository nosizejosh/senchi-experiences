CREATE TABLE "bank_transfer" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"amount_pesewas" integer NOT NULL,
	"received_on" date NOT NULL,
	"bank_reference" text NOT NULL,
	"status" text DEFAULT 'received' NOT NULL,
	"recorded_by" uuid,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reversed_by" uuid,
	"reversed_at" timestamp with time zone,
	"reverse_reason" text,
	CONSTRAINT "bank_transfer_amount_check" CHECK ("bank_transfer"."amount_pesewas" > 0 and "bank_transfer"."amount_pesewas" <= 100000000),
	CONSTRAINT "bank_transfer_status_check" CHECK ("bank_transfer"."status" in ('received', 'reversed') and ("bank_transfer"."status" = 'reversed') = ("bank_transfer"."reversed_at" is not null)),
	CONSTRAINT "bank_transfer_text_check" CHECK (char_length("bank_transfer"."bank_reference") between 3 and 40 and coalesce(char_length("bank_transfer"."reverse_reason"), 0) <= 300)
);
--> statement-breakpoint
ALTER TABLE "corporate_account" ADD COLUMN "credit_days" smallint;--> statement-breakpoint
ALTER TABLE "corporate_account" ADD COLUMN "credit_limit_pesewas" integer;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "on_credit_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "credit_due_on" date;--> statement-breakpoint
ALTER TABLE "bank_transfer" ADD CONSTRAINT "bank_transfer_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_transfer" ADD CONSTRAINT "bank_transfer_recorded_by_user_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_transfer" ADD CONSTRAINT "bank_transfer_reversed_by_user_id_fk" FOREIGN KEY ("reversed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_transfer" ADD CONSTRAINT "bank_transfer_booking_same_org_fk" FOREIGN KEY ("booking_id","organization_id") REFERENCES "public"."booking"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bank_transfer_booking_idx" ON "bank_transfer" USING btree ("booking_id");--> statement-breakpoint
ALTER TABLE "corporate_account" ADD CONSTRAINT "corporate_account_credit_check" CHECK (("corporate_account"."credit_days" is null) = ("corporate_account"."credit_limit_pesewas" is null) and ("corporate_account"."credit_days" is null or "corporate_account"."credit_days" between 1 and 60) and ("corporate_account"."credit_limit_pesewas" is null or "corporate_account"."credit_limit_pesewas" between 100 and 100000000));--> statement-breakpoint
ALTER TABLE "bank_transfer" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "bank_transfer_select_member" ON "bank_transfer" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "bank_transfer" TO postgres;--> statement-breakpoint
GRANT SELECT ON "bank_transfer" TO authenticated;
