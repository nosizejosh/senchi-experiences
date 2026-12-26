CREATE TABLE "around_ask" (
	"id" uuid PRIMARY KEY NOT NULL,
	"table_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"for_date" date NOT NULL,
	"answer" text,
	"answered_at" timestamp with time zone,
	"withdrawn_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "around_ask_once" UNIQUE("table_id","person_id"),
	CONSTRAINT "around_ask_answer_check" CHECK ("around_ask"."answer" is null or "around_ask"."answer" in ('yes', 'no')),
	CONSTRAINT "around_ask_answered_check" CHECK (("around_ask"."answer" is null) = ("around_ask"."answered_at" is null))
);
--> statement-breakpoint
CREATE TABLE "around_person" (
	"id" uuid PRIMARY KEY NOT NULL,
	"booking_id" uuid NOT NULL,
	"first_name" text NOT NULL,
	"ups" jsonb NOT NULL,
	"days_before" integer NOT NULL,
	"adult_at" timestamp with time zone NOT NULL,
	"adult_version" text NOT NULL,
	"off_at" timestamp with time zone,
	"forgotten_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "around_person_booking_id_unique" UNIQUE("booking_id"),
	CONSTRAINT "around_person_days_check" CHECK ("around_person"."days_before" between 0 and 14),
	CONSTRAINT "around_person_name_check" CHECK (char_length("around_person"."first_name") between 1 and 30 or "around_person"."forgotten_at" is not null)
);
--> statement-breakpoint
CREATE TABLE "around_table" (
	"id" uuid PRIMARY KEY NOT NULL,
	"person_id" uuid NOT NULL,
	"line_id" uuid NOT NULL,
	"up" text NOT NULL,
	"seats" integer NOT NULL,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "around_table_seats_check" CHECK ("around_table"."seats" between 1 and 10)
);
--> statement-breakpoint
ALTER TABLE "around_ask" ADD CONSTRAINT "around_ask_table_id_around_table_id_fk" FOREIGN KEY ("table_id") REFERENCES "public"."around_table"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "around_ask" ADD CONSTRAINT "around_ask_person_id_around_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."around_person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "around_person" ADD CONSTRAINT "around_person_booking_id_booking_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "around_table" ADD CONSTRAINT "around_table_person_id_around_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."around_person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "around_table" ADD CONSTRAINT "around_table_line_id_booking_line_id_fk" FOREIGN KEY ("line_id") REFERENCES "public"."booking_line"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "around_ask_person_idx" ON "around_ask" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "around_person_on_idx" ON "around_person" USING btree ("booking_id") WHERE "around_person"."off_at" is null and "around_person"."forgotten_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "around_table_line_open" ON "around_table" USING btree ("line_id") WHERE "around_table"."closed_at" is null;--> statement-breakpoint
CREATE INDEX "around_table_person_idx" ON "around_table" USING btree ("person_id");--> statement-breakpoint
-- #935, D387: only the server reads and writes People around (a guest's choice to meet people is neither their host's nor a partner's to read), so RLS is on with no policy
ALTER TABLE "around_person" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "around_table" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "around_ask" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "around_person", "around_table", "around_ask" TO postgres;
