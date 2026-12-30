CREATE TABLE "duty_call" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"subject" text NOT NULL,
	"booking_id" uuid,
	"run_id" uuid,
	"title" text NOT NULL,
	"what" text NOT NULL,
	"status" text DEFAULT 'calling' NOT NULL,
	"people" jsonb NOT NULL,
	"wait_minutes" smallint NOT NULL,
	"rounds" smallint NOT NULL,
	"step" integer DEFAULT 0 NOT NULL,
	"next_at" timestamp with time zone,
	"taken_by" uuid,
	"taken_at" timestamp with time zone,
	"told_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "duty_call_run_id_unique" UNIQUE("run_id"),
	CONSTRAINT "duty_call_kind_check" CHECK ("duty_call"."kind" in ('stop_unconfirmed', 'driver_missing', 'incident') and "duty_call"."subject" ~ '^(stop|incident):[0-9a-f-]{36}$'),
	CONSTRAINT "duty_call_status_check" CHECK ("duty_call"."status" in ('calling', 'taken', 'nobody', 'over') and ("duty_call"."status" = 'taken') = ("duty_call"."taken_at" is not null)),
	CONSTRAINT "duty_call_counts_check" CHECK ("duty_call"."wait_minutes" between 1 and 240 and "duty_call"."rounds" between 1 and 20 and "duty_call"."step" >= 0)
);
--> statement-breakpoint
CREATE TABLE "duty_day" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"on_date" date NOT NULL,
	"people" jsonb NOT NULL,
	"set_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "duty_day_once" UNIQUE("organization_id","on_date"),
	CONSTRAINT "duty_day_people_check" CHECK (jsonb_typeof("duty_day"."people") = 'array' and jsonb_array_length("duty_day"."people") between 1 and 50)
);
--> statement-breakpoint
CREATE TABLE "duty_person" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" uuid,
	"name" text NOT NULL,
	"phone" text,
	"position" smallint NOT NULL,
	"weekdays" smallint[] DEFAULT '{0,1,2,3,4,5,6}'::smallint[] NOT NULL,
	"ended_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "duty_person_check" CHECK (char_length("duty_person"."name") between 1 and 120 and ("duty_person"."ended_at" is not null or "duty_person"."phone" is not null) and ("duty_person"."phone" is null or "duty_person"."phone" ~ '^\+[1-9][0-9]{7,14}$') and "duty_person"."position" between 1 and 50),
	CONSTRAINT "duty_person_weekdays_check" CHECK (cardinality("duty_person"."weekdays") between 1 and 7 and "duty_person"."weekdays" <@ array[0,1,2,3,4,5,6]::smallint[])
);
--> statement-breakpoint
CREATE TABLE "trip_driver" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"booking_line_id" uuid NOT NULL,
	"name" text NOT NULL,
	"phone" text NOT NULL,
	"car" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"told_version" integer,
	"told_for" date,
	"told_at" timestamp with time zone,
	"told_by_hand" boolean DEFAULT false NOT NULL,
	"by_partner" boolean DEFAULT false NOT NULL,
	"entered_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trip_driver_booking_line_id_unique" UNIQUE("booking_line_id"),
	CONSTRAINT "trip_driver_words_check" CHECK (char_length("trip_driver"."name") between 2 and 80 and "trip_driver"."phone" ~ '^\+[1-9][0-9]{7,14}$' and char_length("trip_driver"."car") between 2 and 80)
);
--> statement-breakpoint
ALTER TABLE "duty_call" ADD CONSTRAINT "duty_call_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duty_call" ADD CONSTRAINT "duty_call_booking_id_booking_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duty_call" ADD CONSTRAINT "duty_call_taken_by_user_id_fk" FOREIGN KEY ("taken_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duty_day" ADD CONSTRAINT "duty_day_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duty_day" ADD CONSTRAINT "duty_day_set_by_user_id_fk" FOREIGN KEY ("set_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duty_person" ADD CONSTRAINT "duty_person_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duty_person" ADD CONSTRAINT "duty_person_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_driver" ADD CONSTRAINT "trip_driver_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_driver" ADD CONSTRAINT "trip_driver_entered_by_user_id_fk" FOREIGN KEY ("entered_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_driver" ADD CONSTRAINT "trip_driver_line_same_org_fk" FOREIGN KEY ("booking_line_id","organization_id") REFERENCES "public"."booking_line"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "duty_call_once" ON "duty_call" USING btree ("kind","subject") WHERE "duty_call"."status" = 'calling';--> statement-breakpoint
CREATE INDEX "duty_call_subject_idx" ON "duty_call" USING btree ("subject","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "duty_person_once" ON "duty_person" USING btree ("organization_id","user_id") WHERE "duty_person"."ended_at" is null;--> statement-breakpoint
-- #1112, D474, D475: who is on duty, who was called, and who drives each pick-up, with names and numbers, so RLS is on with no policy: only the server reads and writes them
ALTER TABLE "duty_person" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "duty_day" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "duty_call" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "trip_driver" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "duty_person", "duty_day", "duty_call", "trip_driver" TO postgres;
