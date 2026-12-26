-- #991, D403: a host reads its own events and a partner those it is named on; platform events and everyone else's stay with the server.
-- Two policies, as the two are different reasons to read. A member reads as "authenticated", never "anon"
CREATE POLICY "activity_event_select_own" ON "activity_event" FOR SELECT TO authenticated USING (level = 'tenant' AND rls.is_org_member(organization_id::text));--> statement-breakpoint
CREATE POLICY "activity_event_select_supplier" ON "activity_event" FOR SELECT TO authenticated USING (level = 'tenant' AND supplier_organization_id IS NOT NULL AND rls.is_org_member(supplier_organization_id::text));--> statement-breakpoint
-- What happened, when, and about which booking: no more. Who, the payment, the ids and the facts are the server's, which names only whom each may see
REVOKE ALL ON "activity_event" FROM authenticated, anon;--> statement-breakpoint
GRANT SELECT ("id", "at", "level", "kind", "organization_id", "supplier_organization_id", "actor_kind", "action", "outcome", "subject_type", "booking_id", "booking_code") ON "activity_event" TO authenticated;
