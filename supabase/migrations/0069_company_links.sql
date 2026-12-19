CREATE TABLE "company_link" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"expires_on" date NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"ended_by" uuid,
	CONSTRAINT "company_link_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "company_link" ADD CONSTRAINT "company_link_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_link" ADD CONSTRAINT "company_link_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_link" ADD CONSTRAINT "company_link_ended_by_user_id_fk" FOREIGN KEY ("ended_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_link" ADD CONSTRAINT "company_link_account_same_org_fk" FOREIGN KEY ("account_id","organization_id") REFERENCES "public"."corporate_account"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "company_link_account_idx" ON "company_link" USING btree ("account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "company_link_one_live_idx" ON "company_link" USING btree ("account_id") WHERE "company_link"."ended_at" is null;--> statement-breakpoint
ALTER TABLE "company_link" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "company_link_select_member" ON "company_link" FOR SELECT TO authenticated USING (rls.is_org_member(organization_id::text));--> statement-breakpoint
GRANT ALL ON "company_link" TO postgres;--> statement-breakpoint
GRANT SELECT ON "company_link" TO authenticated;
