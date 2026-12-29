ALTER TABLE "affiliate" ADD COLUMN "organiser_id" uuid;--> statement-breakpoint
ALTER TABLE "affiliate" ADD CONSTRAINT "affiliate_organiser_id_organization_id_fk" FOREIGN KEY ("organiser_id") REFERENCES "public"."organization"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "affiliate" ADD CONSTRAINT "affiliate_organiser_id_unique" UNIQUE("organiser_id");--> statement-breakpoint
ALTER TABLE "affiliate" ADD CONSTRAINT "affiliate_one_kind_check" CHECK ("affiliate"."organiser_id" is null or "affiliate"."partner_organization_id" is null);