-- #991, D403: a host reads its own events and a partner those it is named on; platform events and everyone else's stay with the server.
-- Two policies, as the two are different reasons to read. A member reads as "authenticated", never "anon"
CREATE POLICY "activity_event_select_own" ON "activity_event" FOR SELECT TO authenticated USING (level = 'tenant' AND rls.is_org_member(organization_id::text));--> statement-breakpoint
CREATE POLICY "activity_event_select_supplier" ON "activity_event" FOR SELECT TO authenticated USING (level = 'tenant' AND supplier_organization_id IS NOT NULL AND rls.is_org_member(supplier_organization_id::text));--> statement-breakpoint
-- Who it was by id, and the ids that tie a story together, are the server's: a policy can't hide a column, so these aren't granted
REVOKE ALL ON "activity_event" FROM authenticated, anon;--> statement-breakpoint
GRANT SELECT ("id", "at", "level", "kind", "organization_id", "supplier_organization_id", "actor_kind", "actor_organization_id", "action", "outcome", "subject_type", "subject_id", "change", "facts", "booking_id", "booking_code") ON "activity_event" TO authenticated;
