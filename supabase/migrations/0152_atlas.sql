CREATE TABLE "atlas_apart" (
	"a" uuid NOT NULL,
	"b" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"said_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "atlas_apart_pk" PRIMARY KEY("a","b"),
	CONSTRAINT "atlas_apart_order_check" CHECK ("atlas_apart"."a" < "atlas_apart"."b")
);
--> statement-breakpoint
CREATE TABLE "atlas_category" (
	"key" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"position" integer NOT NULL,
	"retired_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "atlas_category_key_check" CHECK ("atlas_category"."key" ~ '^[a-z][a-z0-9-]{1,39}$')
);
--> statement-breakpoint
CREATE TABLE "atlas_entry" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"source" text NOT NULL,
	"source_note" text,
	"prospect_id" uuid,
	"name" text,
	"category" text,
	"area_id" uuid,
	"lat" double precision,
	"lng" double precision,
	"contact_name" text,
	"contact_phone" text,
	"about" text,
	"rates" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"rate_in_writing" boolean DEFAULT false NOT NULL,
	"days" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"places" integer,
	"papers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"meeting_lat" double precision,
	"meeting_lng" double precision,
	"meeting_note" text,
	"months" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"season_note" text,
	"access_note" text,
	"consent_who" text,
	"consent" text DEFAULT 'not_asked' NOT NULL,
	"consent_on" date,
	"not_for_sale" boolean DEFAULT false NOT NULL,
	"not_sold" text,
	"not_photographed" text,
	"photo_rights" text DEFAULT 'not_asked' NOT NULL,
	"photo_rights_note" text,
	"verified_on" date,
	"verified_by" uuid,
	"tried_on" date,
	"tried_by" uuid,
	"tried_result" text,
	"tried_note" text,
	"product_id" uuid,
	"merged_into" uuid,
	"merged_how" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "atlas_entry_id_org_unique" UNIQUE("id","organization_id"),
	CONSTRAINT "atlas_entry_source_check" CHECK ("atlas_entry"."source" in ('scout', 'tip', 'lead', 'office', 'catalogue') and ("atlas_entry"."prospect_id" is null or "atlas_entry"."source" = 'scout')),
	CONSTRAINT "atlas_entry_named_check" CHECK ("atlas_entry"."prospect_id" is not null or ("atlas_entry"."name" is not null and "atlas_entry"."category" is not null)),
	CONSTRAINT "atlas_entry_pin_check" CHECK (("atlas_entry"."lat" is null) = ("atlas_entry"."lng" is null) and ("atlas_entry"."lat" is null or ("atlas_entry"."lat" between -90 and 90 and "atlas_entry"."lng" between -180 and 180))),
	CONSTRAINT "atlas_entry_meeting_check" CHECK (("atlas_entry"."meeting_lat" is null) = ("atlas_entry"."meeting_lng" is null) and ("atlas_entry"."meeting_lat" is null or ("atlas_entry"."meeting_lat" between -90 and 90 and "atlas_entry"."meeting_lng" between -180 and 180))),
	CONSTRAINT "atlas_entry_places_check" CHECK ("atlas_entry"."places" is null or "atlas_entry"."places" > 0),
	CONSTRAINT "atlas_entry_words_check" CHECK ("atlas_entry"."consent" in ('not_asked', 'yes', 'no') and "atlas_entry"."photo_rights" in ('not_asked', 'ours', 'allowed', 'refused') and ("atlas_entry"."merged_how" is null or "atlas_entry"."merged_how" in ('phone', 'name', 'person'))),
	CONSTRAINT "atlas_entry_tried_check" CHECK (("atlas_entry"."tried_on" is null) = ("atlas_entry"."tried_result" is null) and ("atlas_entry"."tried_result" is null or "atlas_entry"."tried_result" in ('good', 'again', 'no'))),
	CONSTRAINT "atlas_entry_sale_check" CHECK (not ("atlas_entry"."not_for_sale" and "atlas_entry"."product_id" is not null)),
	CONSTRAINT "atlas_entry_merged_check" CHECK ("atlas_entry"."merged_into" is null or "atlas_entry"."merged_into" <> "atlas_entry"."id")
);
--> statement-breakpoint
ALTER TABLE "atlas_apart" ADD CONSTRAINT "atlas_apart_a_atlas_entry_id_fk" FOREIGN KEY ("a") REFERENCES "public"."atlas_entry"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "atlas_apart" ADD CONSTRAINT "atlas_apart_b_atlas_entry_id_fk" FOREIGN KEY ("b") REFERENCES "public"."atlas_entry"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "atlas_apart" ADD CONSTRAINT "atlas_apart_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "atlas_apart" ADD CONSTRAINT "atlas_apart_said_by_user_id_fk" FOREIGN KEY ("said_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "atlas_entry" ADD CONSTRAINT "atlas_entry_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "atlas_entry" ADD CONSTRAINT "atlas_entry_category_atlas_category_key_fk" FOREIGN KEY ("category") REFERENCES "public"."atlas_category"("key") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "atlas_entry" ADD CONSTRAINT "atlas_entry_verified_by_user_id_fk" FOREIGN KEY ("verified_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "atlas_entry" ADD CONSTRAINT "atlas_entry_tried_by_user_id_fk" FOREIGN KEY ("tried_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "atlas_entry" ADD CONSTRAINT "atlas_entry_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."product"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "atlas_entry" ADD CONSTRAINT "atlas_entry_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "atlas_entry" ADD CONSTRAINT "atlas_entry_prospect_same_org_fk" FOREIGN KEY ("prospect_id","organization_id") REFERENCES "public"."field_prospect"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "atlas_entry" ADD CONSTRAINT "atlas_entry_area_same_org_fk" FOREIGN KEY ("area_id","organization_id") REFERENCES "public"."field_area"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "atlas_entry" ADD CONSTRAINT "atlas_entry_merged_into_fk" FOREIGN KEY ("merged_into") REFERENCES "public"."atlas_entry"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "atlas_category_name_idx" ON "atlas_category" USING btree (lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "atlas_entry_prospect_idx" ON "atlas_entry" USING btree ("prospect_id");--> statement-breakpoint
CREATE UNIQUE INDEX "atlas_entry_product_idx" ON "atlas_entry" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "atlas_entry_org_idx" ON "atlas_entry" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "atlas_entry_merged_idx" ON "atlas_entry" USING btree ("merged_into");--> statement-breakpoint
-- #1109, D455: contacts, rates and test notes are for sys-admins, through the server, which writes down who looked. No policy: nobody reads a row through the database.
ALTER TABLE "atlas_category" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "atlas_entry" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "atlas_apart" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "atlas_category" TO postgres;--> statement-breakpoint
GRANT ALL ON "atlas_entry" TO postgres;--> statement-breakpoint
GRANT ALL ON "atlas_apart" TO postgres;--> statement-breakpoint
-- D454: the eight kinds, in the code until now (layers/field/shared/utils/scouts.ts), and data from here on
INSERT INTO "atlas_category" ("key", "name", "position") VALUES
	('water', 'On the water', 1), ('craft', 'Craft', 2), ('food', 'Food', 3), ('farm', 'Farm', 4),
	('culture', 'Culture', 5), ('nature', 'Nature', 6), ('nightlife', 'Nightlife', 7), ('play', 'Play', 8);--> statement-breakpoint
-- D454: the first area (Josh, 27 Dec 2026). The middle and the radius are ours: they take in the Senchi ferry and Akosombo with 2 km to spare, and are changed in System > Scouts
INSERT INTO "field_area" ("id", "organization_id", "name", "lat", "lng", "radius_metres")
	SELECT gen_random_uuid(), "id", 'Senchi to Akosombo', 6.25, 0.075, 8000 FROM "organization" WHERE "is_platform"
	ON CONFLICT DO NOTHING;--> statement-breakpoint
-- D453: a scout's prospect is an atlas entry, whoever adds it and whatever code is running
CREATE FUNCTION "public"."atlas_entry_for_prospect"() RETURNS trigger LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
	INSERT INTO atlas_entry (id, organization_id, source, prospect_id, created_by, created_at)
	VALUES (gen_random_uuid(), NEW.organization_id, 'scout', NEW.id, NEW.scout_id, NEW.found_at)
	ON CONFLICT (prospect_id) DO NOTHING;
	RETURN NULL;
END
$$;--> statement-breakpoint
CREATE TRIGGER "atlas_entry_for_prospect" AFTER INSERT ON "field_prospect" FOR EACH ROW EXECUTE FUNCTION "public"."atlas_entry_for_prospect"();--> statement-breakpoint
-- A business that is cleared (#1139) takes its entry with it. Of something on sale, by this entry or one it is merged with, the entry stays under its own name and kind, without its pin or contact. The lock is the one every merge takes
CREATE FUNCTION "public"."atlas_entry_outlives_prospect"() RETURNS trigger LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
	PERFORM pg_advisory_xact_lock(hashtext('atlas:' || OLD.organization_id::text));
	UPDATE atlas_entry SET
		name = coalesce(name, OLD.name),
		category = coalesce(category, (SELECT key FROM atlas_category WHERE key = OLD.category), (SELECT key FROM atlas_category ORDER BY position LIMIT 1)),
		prospect_id = NULL, contact_name = NULL, contact_phone = NULL, lat = NULL, lng = NULL
	WHERE prospect_id = OLD.id AND EXISTS (
		-- UNION, not UNION ALL: what is found twice is not walked again
		WITH RECURSIVE one(id, merged_into) AS (
			SELECT e.id, e.merged_into FROM atlas_entry e WHERE e.prospect_id = OLD.id
			UNION
			SELECT e.id, e.merged_into FROM atlas_entry e JOIN one ON e.id = one.merged_into OR e.merged_into = one.id
		)
		SELECT 1 FROM one JOIN atlas_entry e ON e.id = one.id WHERE e.product_id IS NOT NULL
	);
	RETURN OLD;
END
$$;--> statement-breakpoint
CREATE TRIGGER "atlas_entry_outlives_prospect" BEFORE DELETE ON "field_prospect" FOR EACH ROW EXECUTE FUNCTION "public"."atlas_entry_outlives_prospect"();--> statement-breakpoint
INSERT INTO "atlas_entry" ("id", "organization_id", "source", "prospect_id", "created_by", "created_at")
	SELECT gen_random_uuid(), "organization_id", 'scout', "id", "scout_id", "found_at" FROM "field_prospect"
	ON CONFLICT DO NOTHING;
