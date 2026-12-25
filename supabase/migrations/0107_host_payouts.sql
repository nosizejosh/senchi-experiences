CREATE TABLE "host_payout_account" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"recipient_ref" text NOT NULL,
	"hint" text NOT NULL,
	"changed_at" timestamp with time zone NOT NULL,
	"usable_from" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "host_payout_account_organization_id_unique" UNIQUE("organization_id")
);
--> statement-breakpoint
ALTER TABLE "payout_item" ADD COLUMN "gross_pesewas" integer;--> statement-breakpoint
ALTER TABLE "payout_item" ADD COLUMN "taxes_pesewas" integer;--> statement-breakpoint
ALTER TABLE "host_payout_account" ADD CONSTRAINT "host_payout_account_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout_item" ADD CONSTRAINT "payout_item_host_check" CHECK (("payout_item"."gross_pesewas" is null) = ("payout_item"."taxes_pesewas" is null) and ("payout_item"."gross_pesewas" is null or ("payout_item"."taxes_pesewas" >= 0 and "payout_item"."amount_pesewas" <= "payout_item"."gross_pesewas" - "payout_item"."taxes_pesewas")));--> statement-breakpoint
-- Where a host is paid (#730, D328): the server's alone, as a phone's push address is; no policy, so no member reads the code
ALTER TABLE "host_payout_account" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "host_payout_account" TO postgres;
