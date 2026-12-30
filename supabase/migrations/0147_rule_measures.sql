CREATE TABLE "rule_measure" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"measure" text NOT NULL,
	"day" date NOT NULL,
	"part" text DEFAULT '' NOT NULL,
	"value" bigint,
	"unit" text NOT NULL,
	"top" bigint,
	"bottom" bigint,
	"why" text,
	"worked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rule_measure_once" UNIQUE("organization_id","measure","day","part"),
	CONSTRAINT "rule_measure_value_check" CHECK (("rule_measure"."value" is null) = ("rule_measure"."why" is not null)),
	CONSTRAINT "rule_measure_words_check" CHECK ("rule_measure"."measure" ~ '^[a-z][a-z0-9_]{2,60}$' and "rule_measure"."part" ~ '^[a-z0-9_.:-]{0,140}$' and ("rule_measure"."why" is null or "rule_measure"."why" ~ '^[a-z_]{3,40}$')),
	CONSTRAINT "rule_measure_unit_check" CHECK ("rule_measure"."unit" in ('bp', 'pesewas', 'count', 'days', 'hours', 'hundredths'))
);
--> statement-breakpoint
ALTER TABLE "rule_measure" ADD CONSTRAINT "rule_measure_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "rule_measure_day_idx" ON "rule_measure" USING btree ("measure","day");--> statement-breakpoint
-- #1087, D431: the platform's own figures and each host's, written by the jobs and read by the server for sys-admins alone, so RLS is on with no policy
ALTER TABLE "rule_measure" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "rule_measure" TO postgres;
