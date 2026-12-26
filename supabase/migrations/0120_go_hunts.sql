CREATE TABLE "hunt" (
	"id" uuid PRIMARY KEY NOT NULL,
	"group_id" uuid NOT NULL,
	"product_id" uuid,
	"title" text NOT NULL,
	"treasures" jsonb NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"rules" jsonb NOT NULL,
	"marshals" jsonb NOT NULL,
	"crossing_marshal" text,
	"keep_away" text,
	"prize" text,
	"checks" jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"stopped_at" timestamp with time zone,
	"stopped_reason" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hunt_times_check" CHECK ("hunt"."ends_at" > "hunt"."starts_at"),
	CONSTRAINT "hunt_stopped_check" CHECK (("hunt"."stopped_at" is null) = ("hunt"."stopped_reason" is null))
);
--> statement-breakpoint
CREATE TABLE "hunt_find" (
	"id" uuid PRIMARY KEY NOT NULL,
	"hunt_id" uuid NOT NULL,
	"team_id" uuid NOT NULL,
	"treasure" text NOT NULL,
	"member_id" uuid,
	"found_at" timestamp with time zone NOT NULL,
	CONSTRAINT "hunt_find_once" UNIQUE("team_id","treasure")
);
--> statement-breakpoint
CREATE TABLE "hunt_player" (
	"id" uuid PRIMARY KEY NOT NULL,
	"hunt_id" uuid NOT NULL,
	"team_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"ready_at" timestamp with time zone,
	"safety_version" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hunt_player_member_unique" UNIQUE("hunt_id","member_id"),
	CONSTRAINT "hunt_player_ready_check" CHECK (("hunt_player"."ready_at" is null) = ("hunt_player"."safety_version" is null))
);
--> statement-breakpoint
CREATE TABLE "hunt_team" (
	"id" uuid PRIMARY KEY NOT NULL,
	"hunt_id" uuid NOT NULL,
	"idx" integer NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hunt_team_idx_unique" UNIQUE("hunt_id","idx"),
	CONSTRAINT "hunt_team_idx_check" CHECK ("hunt_team"."idx" between 0 and 5),
	CONSTRAINT "hunt_team_name_check" CHECK (char_length("hunt_team"."name") between 1 and 24)
);
--> statement-breakpoint
ALTER TABLE "hunt" ADD CONSTRAINT "hunt_group_id_group_plan_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."group_plan"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hunt" ADD CONSTRAINT "hunt_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."product"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hunt" ADD CONSTRAINT "hunt_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hunt_find" ADD CONSTRAINT "hunt_find_hunt_id_hunt_id_fk" FOREIGN KEY ("hunt_id") REFERENCES "public"."hunt"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hunt_find" ADD CONSTRAINT "hunt_find_team_id_hunt_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."hunt_team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hunt_find" ADD CONSTRAINT "hunt_find_member_id_group_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."group_member"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hunt_player" ADD CONSTRAINT "hunt_player_hunt_id_hunt_id_fk" FOREIGN KEY ("hunt_id") REFERENCES "public"."hunt"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hunt_player" ADD CONSTRAINT "hunt_player_team_id_hunt_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."hunt_team"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hunt_player" ADD CONSTRAINT "hunt_player_member_id_group_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."group_member"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hunt_team" ADD CONSTRAINT "hunt_team_hunt_id_hunt_id_fk" FOREIGN KEY ("hunt_id") REFERENCES "public"."hunt"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hunt_group_idx" ON "hunt" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "hunt_starts_at_idx" ON "hunt" USING btree ("starts_at");--> statement-breakpoint
CREATE INDEX "hunt_find_hunt_idx" ON "hunt_find" USING btree ("hunt_id");--> statement-breakpoint
CREATE INDEX "hunt_player_team_idx" ON "hunt_player" USING btree ("team_id");--> statement-breakpoint
-- #934, D386: only the server reads and writes a hunt (its words and the marshals' numbers), so RLS is on with no policy, as for the shared plan
ALTER TABLE "hunt" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "hunt_team" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "hunt_player" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "hunt_find" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "hunt", "hunt_team", "hunt_player", "hunt_find" TO postgres;
