ALTER TABLE "host_charge" ADD COLUMN "written_off_pesewas" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "host_charge" ADD COLUMN "written_off_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "host_charge" ADD COLUMN "written_off_by" uuid;--> statement-breakpoint
ALTER TABLE "host_charge" ADD COLUMN "write_off_reason" text;--> statement-breakpoint
ALTER TABLE "host_charge" ADD CONSTRAINT "host_charge_written_off_by_user_id_fk" FOREIGN KEY ("written_off_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "host_charge" ADD CONSTRAINT "host_charge_written_off_check" CHECK ("host_charge"."written_off_pesewas" >= 0 and "host_charge"."written_off_pesewas" <= "host_charge"."amount_pesewas" and ("host_charge"."written_off_pesewas" = 0) = ("host_charge"."written_off_at" is null) and ("host_charge"."written_off_pesewas" = 0) = ("host_charge"."write_off_reason" is null));