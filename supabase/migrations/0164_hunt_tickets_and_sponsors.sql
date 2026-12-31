CREATE TABLE "hunt_ticket" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"status" text DEFAULT 'on_sale' NOT NULL,
	"on_date" date NOT NULL,
	"starts" text NOT NULL,
	"ends" text NOT NULL,
	"least" integer NOT NULL,
	"most" integer NOT NULL,
	"decide_at" timestamp with time zone NOT NULL,
	"if_short" text NOT NULL,
	"move_to" date,
	"moved_from" date,
	"rules" jsonb NOT NULL,
	"sold_then" integer,
	"decided_at" timestamp with time zone,
	"called_off" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hunt_ticket_status_check" CHECK ("hunt_ticket"."status" in ('on_sale', 'going', 'moving', 'refunding', 'refunded')),
	CONSTRAINT "hunt_ticket_numbers_check" CHECK ("hunt_ticket"."least" between 2 and "hunt_ticket"."most" and "hunt_ticket"."most" <= 60),
	CONSTRAINT "hunt_ticket_times_check" CHECK ("hunt_ticket"."starts" ~ '^[0-2][0-9]:[0-5][0-9]$' and "hunt_ticket"."ends" > "hunt_ticket"."starts"),
	CONSTRAINT "hunt_ticket_short_check" CHECK ("hunt_ticket"."if_short" in ('move', 'refund') and ("hunt_ticket"."if_short" = 'move') = ("hunt_ticket"."move_to" is not null) and ("hunt_ticket"."move_to" is null or "hunt_ticket"."move_to" > "hunt_ticket"."on_date"))
);
--> statement-breakpoint
CREATE TABLE "hunt_ticket_booking" (
	"id" uuid PRIMARY KEY NOT NULL,
	"ticket_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"to_do" text NOT NULL,
	"from_date" date NOT NULL,
	"state" text DEFAULT 'due' NOT NULL,
	"paid" boolean NOT NULL,
	"tries" integer DEFAULT 0 NOT NULL,
	"tried_at" timestamp with time zone,
	"told_at" timestamp with time zone,
	"done_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hunt_ticket_booking_once" UNIQUE("ticket_id","booking_id","from_date"),
	CONSTRAINT "hunt_ticket_booking_check" CHECK ("hunt_ticket_booking"."to_do" in ('move', 'refund') and "hunt_ticket_booking"."state" in ('due', 'done', 'raised') and ("hunt_ticket_booking"."state" = 'due') = ("hunt_ticket_booking"."done_at" is null))
);
--> statement-breakpoint
CREATE TABLE "hunt_sponsor" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"sponsor_id" uuid NOT NULL,
	"hunt_id" uuid,
	"ticket_id" uuid,
	"title" text NOT NULL,
	"on_date" date NOT NULL,
	"places" jsonb NOT NULL,
	"funds_pesewas" integer NOT NULL,
	"received_on" date,
	"received_reference" text,
	"received_by" uuid,
	"report" jsonb,
	"reported_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hunt_sponsor_of_one_check" CHECK ("hunt_sponsor"."hunt_id" is null or "hunt_sponsor"."ticket_id" is null),
	CONSTRAINT "hunt_sponsor_funds_check" CHECK ("hunt_sponsor"."funds_pesewas" between 0 and 1000000000),
	CONSTRAINT "hunt_sponsor_received_check" CHECK (("hunt_sponsor"."received_on" is null) = ("hunt_sponsor"."received_reference" is null)),
	CONSTRAINT "hunt_sponsor_report_check" CHECK (("hunt_sponsor"."report" is null) = ("hunt_sponsor"."reported_at" is null))
);
--> statement-breakpoint
CREATE TABLE "sponsor" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"line" text,
	"logo_url" text,
	"enabled" boolean DEFAULT false NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sponsor_kind_check" CHECK ("sponsor"."kind" in ('brand', 'mall', 'assembly', 'other')),
	CONSTRAINT "sponsor_words_check" CHECK (char_length("sponsor"."name") between 2 and 60 and ("sponsor"."line" is null or char_length("sponsor"."line") <= 80)),
	CONSTRAINT "sponsor_logo_check" CHECK ("sponsor"."logo_url" is null or (char_length("sponsor"."logo_url") <= 600 and ("sponsor"."logo_url" like 'https://%' or "sponsor"."logo_url" like '/media/%')))
);
--> statement-breakpoint
ALTER TABLE "hunt_ticket" ADD CONSTRAINT "hunt_ticket_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hunt_ticket" ADD CONSTRAINT "hunt_ticket_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hunt_ticket" ADD CONSTRAINT "hunt_ticket_product_same_org_fk" FOREIGN KEY ("product_id","organization_id") REFERENCES "public"."product"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hunt_ticket_booking" ADD CONSTRAINT "hunt_ticket_booking_ticket_id_hunt_ticket_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."hunt_ticket"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hunt_ticket_booking" ADD CONSTRAINT "hunt_ticket_booking_booking_id_booking_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."booking"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hunt_sponsor" ADD CONSTRAINT "hunt_sponsor_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hunt_sponsor" ADD CONSTRAINT "hunt_sponsor_sponsor_id_sponsor_id_fk" FOREIGN KEY ("sponsor_id") REFERENCES "public"."sponsor"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hunt_sponsor" ADD CONSTRAINT "hunt_sponsor_hunt_id_hunt_id_fk" FOREIGN KEY ("hunt_id") REFERENCES "public"."hunt"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hunt_sponsor" ADD CONSTRAINT "hunt_sponsor_ticket_id_hunt_ticket_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."hunt_ticket"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hunt_sponsor" ADD CONSTRAINT "hunt_sponsor_received_by_user_id_fk" FOREIGN KEY ("received_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hunt_sponsor" ADD CONSTRAINT "hunt_sponsor_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sponsor" ADD CONSTRAINT "sponsor_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sponsor" ADD CONSTRAINT "sponsor_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "hunt_ticket_one_standing" ON "hunt_ticket" USING btree ("product_id") WHERE "hunt_ticket"."status" in ('on_sale', 'moving', 'refunding');--> statement-breakpoint
CREATE INDEX "hunt_ticket_decide_idx" ON "hunt_ticket" USING btree ("status","decide_at");--> statement-breakpoint
CREATE INDEX "hunt_ticket_booking_state_idx" ON "hunt_ticket_booking" USING btree ("state","told_at");--> statement-breakpoint
CREATE INDEX "hunt_ticket_booking_booking_idx" ON "hunt_ticket_booking" USING btree ("booking_id");--> statement-breakpoint
CREATE UNIQUE INDEX "hunt_sponsor_one_a_hunt" ON "hunt_sponsor" USING btree ("hunt_id") WHERE "hunt_sponsor"."hunt_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "hunt_sponsor_one_a_ticket" ON "hunt_sponsor" USING btree ("ticket_id") WHERE "hunt_sponsor"."ticket_id" is not null;--> statement-breakpoint
CREATE INDEX "hunt_sponsor_sponsor_idx" ON "hunt_sponsor" USING btree ("sponsor_id");--> statement-breakpoint
CREATE INDEX "sponsor_org_idx" ON "sponsor" USING btree ("organization_id");--> statement-breakpoint
-- #1114, D517, D518: hunts by the ticket, whose bookings they move or refund, and who sponsors them. No policy: nobody reads a row through the database.
ALTER TABLE "hunt_ticket" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "hunt_ticket_booking" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sponsor" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "hunt_sponsor" ENABLE ROW LEVEL SECURITY;
