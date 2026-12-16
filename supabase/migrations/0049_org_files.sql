ALTER TABLE "file" ADD COLUMN "organization_id" uuid;--> statement-breakpoint
ALTER TABLE "file" ADD CONSTRAINT "file_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "file_organization_idx" ON "file" USING btree ("organization_id","created_at");--> statement-breakpoint
ALTER TABLE "file" ADD CONSTRAINT "file_id_org_unique" UNIQUE("id","organization_id");--> statement-breakpoint
-- Organisation file stores (#267, D164): members read their organisation's files.
-- The earlier own-upload policies stay; platform-wide uploads (organization_id null) match none of these.
CREATE POLICY "file_select_member" ON "file" FOR SELECT TO authenticated USING (organization_id IS NOT NULL AND rls.is_org_member(organization_id::text));
--> statement-breakpoint
-- The starter's own-upload policies now cover only uploads with no organisation, so they can't
-- put a row into an organisation or keep someone who left reading it (#265)
ALTER POLICY "files_select_own" ON "file" USING (organization_id IS NULL AND uploaded_by::text = rls.user_id());--> statement-breakpoint
ALTER POLICY "files_insert_own" ON "file" WITH CHECK (organization_id IS NULL AND uploaded_by::text = rls.user_id());--> statement-breakpoint
ALTER POLICY "files_update_own" ON "file" USING (organization_id IS NULL AND uploaded_by::text = rls.user_id()) WITH CHECK (organization_id IS NULL AND uploaded_by::text = rls.user_id());--> statement-breakpoint
ALTER POLICY "files_delete_own" ON "file" USING (organization_id IS NULL AND uploaded_by::text = rls.user_id());
