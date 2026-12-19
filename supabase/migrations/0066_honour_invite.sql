CREATE TABLE "memory_invite" (
	"id" uuid PRIMARY KEY NOT NULL,
	"group_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"made_by" uuid,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "memory_invite_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "memory_member" ADD COLUMN "honour" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "memory_invite" ADD CONSTRAINT "memory_invite_group_id_group_plan_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."group_plan"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_invite" ADD CONSTRAINT "memory_invite_made_by_memory_member_id_fk" FOREIGN KEY ("made_by") REFERENCES "public"."memory_member"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "memory_invite_group_idx" ON "memory_invite" USING btree ("group_id");--> statement-breakpoint
CREATE UNIQUE INDEX "memory_member_honour_unique" ON "memory_member" USING btree ("group_id") WHERE "memory_member"."honour";--> statement-breakpoint
ALTER TABLE "memory_member" ADD CONSTRAINT "memory_member_honour_check" CHECK (not "memory_member"."honour" or ("memory_member"."group_member_id" is null and "memory_member"."role" = 'member'));--> statement-breakpoint
-- RLS on with no policy, like the other album tables: only the server (owner connection) reads and writes (D208)
ALTER TABLE "memory_invite" ENABLE ROW LEVEL SECURITY;