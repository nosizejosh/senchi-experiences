CREATE TABLE "group_traveller" (
	"id" uuid PRIMARY KEY NOT NULL,
	"group_id" uuid NOT NULL,
	"member_id" uuid,
	"added_by" uuid,
	"first_name" text NOT NULL,
	"skips" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"note" text,
	"removed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "group_traveller_first_name_check" CHECK (char_length("group_traveller"."first_name") between 1 and 30),
	CONSTRAINT "group_traveller_note_check" CHECK ("group_traveller"."note" is null or char_length("group_traveller"."note") <= 200)
);
--> statement-breakpoint
ALTER TABLE "group_traveller" ADD CONSTRAINT "group_traveller_group_id_group_plan_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."group_plan"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_traveller" ADD CONSTRAINT "group_traveller_member_id_group_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."group_member"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_traveller" ADD CONSTRAINT "group_traveller_added_by_group_member_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."group_member"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "group_traveller_group_idx" ON "group_traveller" USING btree ("group_id");--> statement-breakpoint
CREATE UNIQUE INDEX "group_traveller_one_per_member" ON "group_traveller" USING btree ("group_id","member_id") WHERE "group_traveller"."member_id" is not null and "group_traveller"."removed_at" is null;--> statement-breakpoint
-- Server only, like the other shared plan tables (D160, D176): RLS on with no policy
ALTER TABLE "group_traveller" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "group_traveller" TO postgres;
