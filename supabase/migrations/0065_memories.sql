CREATE TABLE "memory_heart" (
	"item_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "memory_heart_item_member_unique" UNIQUE("item_id","member_id")
);
--> statement-breakpoint
CREATE TABLE "memory_item" (
	"id" uuid PRIMARY KEY NOT NULL,
	"group_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"shelf" text DEFAULT 'group' NOT NULL,
	"stop" text,
	"taken_at" timestamp with time zone NOT NULL,
	"seconds" integer,
	"width" integer,
	"height" integer,
	"size" integer NOT NULL,
	"type" text NOT NULL,
	"object_key" text NOT NULL,
	"small_key" text,
	"client_id" text NOT NULL,
	"hidden_from_story" boolean DEFAULT false NOT NULL,
	"hidden_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "memory_item_member_client_unique" UNIQUE("member_id","client_id"),
	CONSTRAINT "memory_item_kind_check" CHECK ("memory_item"."kind" in ('photo', 'clip')),
	CONSTRAINT "memory_item_shelf_check" CHECK ("memory_item"."shelf" in ('group', 'partner')),
	CONSTRAINT "memory_item_hidden_check" CHECK ("memory_item"."hidden_from_story" or "memory_item"."hidden_by" is null)
);
--> statement-breakpoint
CREATE TABLE "memory_key" (
	"id" uuid PRIMARY KEY NOT NULL,
	"member_id" uuid NOT NULL,
	"key_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "memory_key_key_hash_unique" UNIQUE("key_hash")
);
--> statement-breakpoint
CREATE TABLE "memory_member" (
	"id" uuid PRIMARY KEY NOT NULL,
	"group_id" uuid NOT NULL,
	"group_member_id" uuid,
	"role" text DEFAULT 'member' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "memory_member_group_member_unique" UNIQUE("group_id","group_member_id"),
	CONSTRAINT "memory_member_role_check" CHECK ("memory_member"."role" in ('organiser', 'member'))
);
--> statement-breakpoint
CREATE TABLE "memory_reminder" (
	"id" uuid PRIMARY KEY NOT NULL,
	"group_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"endpoint" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"allowlisted" boolean DEFAULT false NOT NULL,
	"sent_at" timestamp with time zone,
	"outcome" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "memory_reminder_member_endpoint_unique" UNIQUE("member_id","endpoint"),
	CONSTRAINT "memory_reminder_outcome_check" CHECK ("memory_reminder"."outcome" is null or "memory_reminder"."outcome" in ('sent', 'held', 'gone', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "memory_heart" ADD CONSTRAINT "memory_heart_item_id_memory_item_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."memory_item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_heart" ADD CONSTRAINT "memory_heart_member_id_memory_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."memory_member"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_item" ADD CONSTRAINT "memory_item_group_id_group_plan_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."group_plan"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_item" ADD CONSTRAINT "memory_item_member_id_memory_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."memory_member"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_item" ADD CONSTRAINT "memory_item_hidden_by_memory_member_id_fk" FOREIGN KEY ("hidden_by") REFERENCES "public"."memory_member"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_key" ADD CONSTRAINT "memory_key_member_id_memory_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."memory_member"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_member" ADD CONSTRAINT "memory_member_group_id_group_plan_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."group_plan"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_member" ADD CONSTRAINT "memory_member_group_member_id_group_member_id_fk" FOREIGN KEY ("group_member_id") REFERENCES "public"."group_member"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_reminder" ADD CONSTRAINT "memory_reminder_group_id_group_plan_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."group_plan"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_reminder" ADD CONSTRAINT "memory_reminder_member_id_memory_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."memory_member"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "memory_heart_member_idx" ON "memory_heart" USING btree ("member_id");--> statement-breakpoint
CREATE INDEX "memory_item_group_idx" ON "memory_item" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "memory_item_member_idx" ON "memory_item" USING btree ("member_id");--> statement-breakpoint
CREATE INDEX "memory_key_member_idx" ON "memory_key" USING btree ("member_id");--> statement-breakpoint
CREATE INDEX "memory_member_group_idx" ON "memory_member" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "memory_reminder_group_idx" ON "memory_reminder" USING btree ("group_id");--> statement-breakpoint
-- Memories (#133, D208, D243): RLS on with no policy, like the group tables; only the server's owner connection reads them
ALTER TABLE "memory_member" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "memory_key" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "memory_item" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "memory_heart" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "memory_reminder" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "memory_member", "memory_key", "memory_item", "memory_heart", "memory_reminder" TO postgres;
