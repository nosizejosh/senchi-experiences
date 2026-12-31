CREATE TABLE "partner_agreement" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"prospect_id" uuid,
	"partnership_id" uuid,
	"scout_id" uuid,
	"status" text DEFAULT 'open' NOT NULL,
	"version" text NOT NULL,
	"body" text NOT NULL,
	"schedule" jsonb NOT NULL,
	"party" text NOT NULL,
	"phone" text NOT NULL,
	"text_hash" text NOT NULL,
	"opens_until" timestamp with time zone NOT NULL,
	"code_hash" text,
	"code_until" timestamp with time zone,
	"code_tries" integer DEFAULT 0 NOT NULL,
	"codes_sent" integer DEFAULT 0 NOT NULL,
	"code_sent_at" timestamp with time zone,
	"signed_name" text,
	"ticked" jsonb,
	"signed_at" timestamp with time zone,
	"signed_on" text,
	"countersigned_by" uuid,
	"countersigned_name" text,
	"countersigned_at" timestamp with time zone,
	"copy_status" text,
	"void_why" text,
	"void_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "partner_agreement_status_check" CHECK ("partner_agreement"."status" in ('open', 'signed', 'countersigned', 'void')),
	CONSTRAINT "partner_agreement_phone_check" CHECK ("partner_agreement"."phone" ~ '^\+[1-9][0-9]{7,14}$'),
	CONSTRAINT "partner_agreement_hash_check" CHECK ("partner_agreement"."text_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "partner_agreement_signed_check" CHECK (("partner_agreement"."signed_at" is null) = ("partner_agreement"."signed_name" is null) and ("partner_agreement"."signed_at" is null) = ("partner_agreement"."ticked" is null) and ("partner_agreement"."signed_at" is null) = ("partner_agreement"."signed_on" is null) and ("partner_agreement"."signed_on" is null or "partner_agreement"."signed_on" in ('scout', 'own'))),
	CONSTRAINT "partner_agreement_order_check" CHECK (("partner_agreement"."status" <> 'open' or "partner_agreement"."signed_at" is null) and ("partner_agreement"."status" not in ('signed', 'countersigned') or "partner_agreement"."signed_at" is not null) and ("partner_agreement"."status" = 'countersigned') = ("partner_agreement"."countersigned_at" is not null) and ("partner_agreement"."countersigned_at" is null) = ("partner_agreement"."countersigned_name" is null)),
	CONSTRAINT "partner_agreement_void_check" CHECK (("partner_agreement"."status" = 'void') = ("partner_agreement"."void_at" is not null) and ("partner_agreement"."status" = 'void') = ("partner_agreement"."void_why" is not null) and ("partner_agreement"."void_why" is null or "partner_agreement"."void_why" in ('replaced', 'changed', 'office', 'cleared'))),
	CONSTRAINT "partner_agreement_copy_check" CHECK ("partner_agreement"."copy_status" is null or "partner_agreement"."copy_status" in ('sending', 'sent', 'held', 'failed', 'not_sent'))
);
--> statement-breakpoint
CREATE TABLE "scout_phone" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"phone" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "scout_phone_check" CHECK ("scout_phone"."phone" ~ '^\+[1-9][0-9]{7,14}$')
);
--> statement-breakpoint
ALTER TABLE "partner_agreement" ADD CONSTRAINT "partner_agreement_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_agreement" ADD CONSTRAINT "partner_agreement_prospect_id_field_prospect_id_fk" FOREIGN KEY ("prospect_id") REFERENCES "public"."field_prospect"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_agreement" ADD CONSTRAINT "partner_agreement_partnership_id_partnership_id_fk" FOREIGN KEY ("partnership_id") REFERENCES "public"."partnership"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_agreement" ADD CONSTRAINT "partner_agreement_scout_id_user_id_fk" FOREIGN KEY ("scout_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partner_agreement" ADD CONSTRAINT "partner_agreement_countersigned_by_user_id_fk" FOREIGN KEY ("countersigned_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scout_phone" ADD CONSTRAINT "scout_phone_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scout_phone" ADD CONSTRAINT "scout_phone_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "partner_agreement_live_idx" ON "partner_agreement" USING btree ("prospect_id") WHERE "partner_agreement"."status" in ('open', 'signed');--> statement-breakpoint
CREATE INDEX "partner_agreement_status_idx" ON "partner_agreement" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "partner_agreement_partnership_idx" ON "partner_agreement" USING btree ("partnership_id");--> statement-breakpoint
-- #1105, D505: what was read never changes, a signature never changes once given, and what both signed is never deleted. Held here, so no code or hand can.
CREATE FUNCTION "public"."partner_agreement_fixed"() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.countersigned_at IS NOT NULL THEN RAISE EXCEPTION 'an agreement both signed is kept' USING ERRCODE = 'restrict_violation'; END IF;
    RETURN OLD;
  END IF;
  IF (NEW.id, NEW.organization_id, NEW.version, NEW.body, NEW.schedule, NEW.party, NEW.phone, NEW.text_hash, NEW.created_at)
    IS DISTINCT FROM (OLD.id, OLD.organization_id, OLD.version, OLD.body, OLD.schedule, OLD.party, OLD.phone, OLD.text_hash, OLD.created_at) THEN
    RAISE EXCEPTION 'the words of an agreement never change' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.signed_at IS NOT NULL AND (NEW.signed_at, NEW.signed_name, NEW.ticked, NEW.signed_on) IS DISTINCT FROM (OLD.signed_at, OLD.signed_name, OLD.ticked, OLD.signed_on) THEN
    RAISE EXCEPTION 'a signature never changes' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.countersigned_at IS NOT NULL AND ((NEW.status, NEW.countersigned_at, NEW.countersigned_name) IS DISTINCT FROM (OLD.status, OLD.countersigned_at, OLD.countersigned_name)
    OR (NEW.countersigned_by IS NOT NULL AND NEW.countersigned_by IS DISTINCT FROM OLD.countersigned_by) OR (NEW.partnership_id IS NOT NULL AND NEW.partnership_id IS DISTINCT FROM OLD.partnership_id)) THEN
    RAISE EXCEPTION 'an agreement both signed never changes' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.status = 'void' AND NEW.status <> 'void' THEN RAISE EXCEPTION 'an ended agreement stays ended' USING ERRCODE = 'restrict_violation'; END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER "partner_agreement_fixed" BEFORE UPDATE OR DELETE ON "partner_agreement" FOR EACH ROW EXECUTE FUNCTION "public"."partner_agreement_fixed"();--> statement-breakpoint
-- No policy on either: only the server reads who signed, and a scout's own number
ALTER TABLE "partner_agreement" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "scout_phone" ENABLE ROW LEVEL SECURITY;
