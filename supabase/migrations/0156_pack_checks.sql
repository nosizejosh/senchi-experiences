CREATE TABLE "field_verify" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"prospect_id" uuid NOT NULL,
	"scout_id" uuid,
	"stage" text DEFAULT 'call' NOT NULL,
	"sent_at" timestamp with time zone NOT NULL,
	"tries" integer DEFAULT 0 NOT NULL,
	"last_try_at" timestamp with time zone,
	"called_at" timestamp with time zone,
	"called_by" uuid,
	"test_day" date,
	"tester_id" uuid,
	"tested_on" date,
	"tested_at" timestamp with time zone,
	"recorded_by" uuid,
	"asked" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"answers" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"test_note" text,
	"failed_at" text,
	"failed" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"failed_note" text,
	"ended_at" timestamp with time zone,
	"fee_earned_at" timestamp with time zone,
	"product_id" uuid,
	"listed_at" timestamp with time zone,
	"listed_by" uuid,
	"draft" jsonb,
	"drafted_at" timestamp with time zone,
	"wording" jsonb,
	"wording_at" timestamp with time zone,
	"wording_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "field_verify_stage_check" CHECK ("field_verify"."stage" in ('call', 'test', 'passed', 'returned', 'taken_back') and ("field_verify"."stage" in ('call', 'test')) = ("field_verify"."ended_at" is null)),
	CONSTRAINT "field_verify_tester_check" CHECK ("field_verify"."scout_id" is null or (("field_verify"."tester_id" is null or "field_verify"."tester_id" <> "field_verify"."scout_id") and ("field_verify"."called_by" is null or "field_verify"."called_by" <> "field_verify"."scout_id") and ("field_verify"."recorded_by" is null or "field_verify"."recorded_by" <> "field_verify"."scout_id"))),
	CONSTRAINT "field_verify_passed_check" CHECK ("field_verify"."stage" <> 'passed' or ("field_verify"."called_at" is not null and "field_verify"."tested_on" is not null)),
	CONSTRAINT "field_verify_failed_check" CHECK (("field_verify"."stage" = 'returned') = ("field_verify"."failed_at" is not null) and ("field_verify"."failed_at" is null or "field_verify"."failed_at" in ('call', 'test', 'passed')))
);
--> statement-breakpoint
ALTER TABLE "field_pack" ADD COLUMN "words" text;--> statement-breakpoint
ALTER TABLE "field_verify" ADD CONSTRAINT "field_verify_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_verify" ADD CONSTRAINT "field_verify_scout_id_user_id_fk" FOREIGN KEY ("scout_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_verify" ADD CONSTRAINT "field_verify_called_by_user_id_fk" FOREIGN KEY ("called_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_verify" ADD CONSTRAINT "field_verify_tester_id_user_id_fk" FOREIGN KEY ("tester_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_verify" ADD CONSTRAINT "field_verify_recorded_by_user_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_verify" ADD CONSTRAINT "field_verify_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."product"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_verify" ADD CONSTRAINT "field_verify_listed_by_user_id_fk" FOREIGN KEY ("listed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_verify" ADD CONSTRAINT "field_verify_wording_by_user_id_fk" FOREIGN KEY ("wording_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_verify" ADD CONSTRAINT "field_verify_prospect_same_org_fk" FOREIGN KEY ("prospect_id","organization_id") REFERENCES "public"."field_prospect"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "field_verify_prospect_idx" ON "field_verify" USING btree ("prospect_id","sent_at");--> statement-breakpoint
CREATE INDEX "field_verify_stage_idx" ON "field_verify" USING btree ("organization_id","stage");--> statement-breakpoint
CREATE UNIQUE INDEX "field_verify_open_idx" ON "field_verify" USING btree ("prospect_id") WHERE "field_verify"."stage" in ('call', 'test');--> statement-breakpoint
CREATE UNIQUE INDEX "field_verify_fee_idx" ON "field_verify" USING btree ("prospect_id") WHERE "field_verify"."fee_earned_at" is not null;--> statement-breakpoint
-- Only the server reads it: what we wrote about a partner, and who tested it (D456)
ALTER TABLE "field_verify" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "field_verify" TO postgres;--> statement-breakpoint
-- A pack that is sent is in the queue, whatever code sends it; taken back, it is out of it. Sent back by us, its row has ended already and is left alone
CREATE FUNCTION "public"."field_verify_for_pack"() RETURNS trigger LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
	IF NEW.status = 'submitted' AND (TG_OP = 'INSERT' OR OLD.status <> 'submitted') THEN
		INSERT INTO field_verify (organization_id, prospect_id, scout_id, sent_at)
		SELECT NEW.organization_id, NEW.prospect_id, p.scout_id, NEW.submitted_at FROM field_prospect p WHERE p.id = NEW.prospect_id;
	ELSIF TG_OP = 'UPDATE' AND OLD.status = 'submitted' AND NEW.status = 'draft' THEN
		UPDATE field_verify SET stage = 'taken_back', ended_at = now(), updated_at = now() WHERE prospect_id = NEW.prospect_id AND stage IN ('call', 'test');
	END IF;
	RETURN NULL;
END
$$;--> statement-breakpoint
CREATE TRIGGER "field_verify_for_pack" AFTER INSERT OR UPDATE OF "status" ON "field_pack" FOR EACH ROW EXECUTE FUNCTION "public"."field_verify_for_pack"();--> statement-breakpoint
-- Packs sent before this wait from the day they were sent
INSERT INTO "field_verify" ("organization_id", "prospect_id", "scout_id", "sent_at")
	SELECT k."organization_id", k."prospect_id", p."scout_id", k."submitted_at" FROM "field_pack" k JOIN "field_prospect" p ON p."id" = k."prospect_id" WHERE k."status" = 'submitted';
