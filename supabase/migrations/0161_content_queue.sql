CREATE TABLE "content_item" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"memory_item_id" uuid,
	"partner_organization_id" uuid,
	"product_id" uuid,
	"photo_id" uuid,
	"made" text NOT NULL,
	"people" text,
	"people_where" text,
	"shows" text,
	"words" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"edited" jsonb,
	"note" text,
	"version" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'writing' NOT NULL,
	"approval_id" uuid,
	"asked_by" uuid,
	"ready_by" uuid,
	"ready_at" timestamp with time zone,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "content_item_kind_check" CHECK (("content_item"."kind" = 'post' and "content_item"."memory_item_id" is not null and ("content_item"."people" is not null or "content_item"."status" = 'off') and "content_item"."partner_organization_id" is null and "content_item"."product_id" is null and "content_item"."photo_id" is null) or ("content_item"."kind" = 'kit' and "content_item"."memory_item_id" is null and "content_item"."people" is null and "content_item"."partner_organization_id" is not null and "content_item"."product_id" is not null and "content_item"."photo_id" is not null)),
	CONSTRAINT "content_item_made_check" CHECK ("content_item"."made" in ('camera', 'ai_edited', 'ai_made')),
	CONSTRAINT "content_item_people_check" CHECK ("content_item"."people" is null or ("content_item"."people" = 'none' and "content_item"."people_where" is null) or ("content_item"."people" = 'agreed' and "content_item"."people_where" is not null)),
	CONSTRAINT "content_item_status_check" CHECK ("content_item"."status" in ('writing', 'written', 'ready', 'failed', 'off'))
);
--> statement-breakpoint
ALTER TABLE "content_item" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "memory_item" ADD COLUMN "public_ok_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "memory_item" ADD COLUMN "public_ok_words" text;--> statement-breakpoint
ALTER TABLE "memory_item" ADD COLUMN "public_ok_ai" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "memory_item" ADD COLUMN "public_no_by" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
UPDATE "memory_item" SET "public_no_by" = ARRAY["hidden_by"] WHERE "hidden_by" IS NOT NULL AND "hidden_by" IS DISTINCT FROM "member_id";--> statement-breakpoint
ALTER TABLE "content_item" ADD CONSTRAINT "content_item_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_item" ADD CONSTRAINT "content_item_memory_item_id_memory_item_id_fk" FOREIGN KEY ("memory_item_id") REFERENCES "public"."memory_item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_item" ADD CONSTRAINT "content_item_partner_organization_id_organization_id_fk" FOREIGN KEY ("partner_organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_item" ADD CONSTRAINT "content_item_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."product"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_item" ADD CONSTRAINT "content_item_approval_id_approval_id_fk" FOREIGN KEY ("approval_id") REFERENCES "public"."approval"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_item" ADD CONSTRAINT "content_item_asked_by_user_id_fk" FOREIGN KEY ("asked_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_item" ADD CONSTRAINT "content_item_ready_by_user_id_fk" FOREIGN KEY ("ready_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "content_item_photo_idx" ON "content_item" USING btree ("memory_item_id") WHERE "content_item"."status" <> 'off';--> statement-breakpoint
CREATE UNIQUE INDEX "content_item_partner_idx" ON "content_item" USING btree ("partner_organization_id") WHERE "content_item"."status" <> 'off';--> statement-breakpoint
CREATE INDEX "content_item_org_idx" ON "content_item" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "memory_item_public_idx" ON "memory_item" USING btree ("public_ok_at") WHERE "memory_item"."public_ok_at" is not null;--> statement-breakpoint
ALTER TABLE "memory_item" ADD CONSTRAINT "memory_item_public_check" CHECK ("memory_item"."public_ok_at" is null or ("memory_item"."kind" = 'photo' and "memory_item"."shelf" = 'group' and "memory_item"."public_ok_words" is not null));