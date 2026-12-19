ALTER TABLE "product" ADD COLUMN "delivers_photos" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "memory_item" ADD COLUMN "supplier_organization_id" uuid;--> statement-breakpoint
ALTER TABLE "memory_member" ADD COLUMN "partner_organization_id" uuid;--> statement-breakpoint
ALTER TABLE "memory_member" ADD COLUMN "show_partner_in_main" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "memory_item" ADD CONSTRAINT "memory_item_supplier_organization_id_organization_id_fk" FOREIGN KEY ("supplier_organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_member" ADD CONSTRAINT "memory_member_partner_organization_id_organization_id_fk" FOREIGN KEY ("partner_organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_member" ADD CONSTRAINT "memory_member_partner_unique" UNIQUE("group_id","partner_organization_id");--> statement-breakpoint
ALTER TABLE "memory_item" ADD CONSTRAINT "memory_item_supplier_check" CHECK (("memory_item"."shelf" = 'partner') = ("memory_item"."supplier_organization_id" is not null));--> statement-breakpoint
ALTER TABLE "memory_member" ADD CONSTRAINT "memory_member_partner_check" CHECK ("memory_member"."partner_organization_id" is null or ("memory_member"."group_member_id" is null and not "memory_member"."honour" and "memory_member"."role" = 'member'));