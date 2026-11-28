-- Migration: Organization RLS Policies
-- Enable RLS on organization-related tables and create access policies.
-- Uses SECURITY DEFINER helper functions to avoid infinite recursion.

-- ============================================================================
-- SECURITY DEFINER HELPER FUNCTIONS
-- These run with elevated privileges to avoid RLS recursion
-- ============================================================================

CREATE OR REPLACE FUNCTION rls.is_org_member(org_id text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, rls, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM member
    WHERE member.organization_id::text = org_id
    AND member.user_id::text = rls.user_id()
  )
$$;

CREATE OR REPLACE FUNCTION rls.is_org_owner(org_id text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, rls, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM member
    WHERE member.organization_id::text = org_id
    AND member.user_id::text = rls.user_id()
    AND member.role = 'owner'
  )
$$;

CREATE OR REPLACE FUNCTION rls.is_org_admin(org_id text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, rls, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM member
    WHERE member.organization_id::text = org_id
    AND member.user_id::text = rls.user_id()
    AND member.role IN ('owner', 'admin')
  )
$$;

CREATE OR REPLACE FUNCTION rls.user_org_ids() RETURNS SETOF text LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, rls, pg_temp
AS $$
  SELECT organization_id::text FROM member
  WHERE user_id::text = rls.user_id()
$$;

GRANT EXECUTE ON FUNCTION rls.is_org_member(text) TO authenticated;
GRANT EXECUTE ON FUNCTION rls.is_org_owner(text) TO authenticated;
GRANT EXECUTE ON FUNCTION rls.is_org_admin(text) TO authenticated;
GRANT EXECUTE ON FUNCTION rls.user_org_ids() TO authenticated;

-- ============================================================================
-- ORGANIZATION TABLE
-- ============================================================================

ALTER TABLE "organization" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "org_select_member" ON "organization" FOR SELECT TO authenticated USING (rls.is_org_member(id::text));

CREATE POLICY "org_update_owner" ON "organization" FOR UPDATE TO authenticated USING (rls.is_org_owner(id::text)) WITH CHECK (rls.is_org_owner(id::text));

CREATE POLICY "org_delete_owner" ON "organization" FOR DELETE TO authenticated USING (rls.is_org_owner(id::text));

-- No INSERT policy - organization creation handled by Better Auth via admin connection

-- ============================================================================
-- MEMBER TABLE
-- ============================================================================

ALTER TABLE "member" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "member_select_same_org" ON "member" FOR SELECT TO authenticated USING (organization_id::text IN (SELECT rls.user_org_ids()));

CREATE POLICY "member_update_admin" ON "member" FOR UPDATE TO authenticated USING (rls.is_org_admin(organization_id::text)) WITH CHECK (rls.is_org_admin(organization_id::text));

CREATE POLICY "member_delete_admin" ON "member" FOR DELETE TO authenticated USING (rls.is_org_admin(organization_id::text));

-- No INSERT policy - member creation handled by Better Auth via admin connection

-- ============================================================================
-- INVITATION TABLE
-- ============================================================================

ALTER TABLE "invitation" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "invitation_select_admin" ON "invitation" FOR SELECT TO authenticated USING (rls.is_org_admin(organization_id::text) OR email = rls.user_email());

CREATE POLICY "invitation_update_admin" ON "invitation" FOR UPDATE TO authenticated USING (rls.is_org_admin(organization_id::text)) WITH CHECK (rls.is_org_admin(organization_id::text));

CREATE POLICY "invitation_delete_admin" ON "invitation" FOR DELETE TO authenticated USING (rls.is_org_admin(organization_id::text));

-- No INSERT policy - invitation creation handled by Better Auth via admin connection

-- ============================================================================
-- SESSION TABLE
-- ============================================================================

ALTER TABLE "session" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "session_select_own" ON "session" FOR SELECT TO authenticated USING (user_id::text = rls.user_id());

CREATE POLICY "session_update_own" ON "session" FOR UPDATE TO authenticated USING (user_id::text = rls.user_id()) WITH CHECK (user_id::text = rls.user_id());

CREATE POLICY "session_delete_own" ON "session" FOR DELETE TO authenticated USING (user_id::text = rls.user_id());

-- No INSERT policy - session creation handled by Better Auth via admin connection

-- ============================================================================
-- SUMMARY OF ORGANIZATION RLS POLICIES
-- ============================================================================
-- 
-- Table          | SELECT      | INSERT | UPDATE      | DELETE      | Notes
-- ---------------|-------------|--------|-------------|-------------|------------------
-- organization   | member      | -      | owner       | owner       | Uses rls.is_org_member()
-- member         | same_org    | -      | admin/owner | admin/owner | Uses rls.user_org_ids()
-- invitation     | admin+email | -      | admin/owner | admin/owner | Uses rls.is_org_admin()
-- session        | own         | -      | own         | own         | Uses rls.user_id()
--
-- Helper Functions (SECURITY DEFINER to avoid recursion):
-- - rls.is_org_member(org_id) - Check if user is member of org
-- - rls.is_org_owner(org_id) - Check if user is owner of org
-- - rls.is_org_admin(org_id) - Check if user is admin/owner of org
-- - rls.user_org_ids() - Get all org IDs where user is member
