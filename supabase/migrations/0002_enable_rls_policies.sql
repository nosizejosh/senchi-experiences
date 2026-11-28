-- Migration: Enable RLS and Create Policies
-- Enables RLS and creates policies for all tables.
-- Better Auth and admin endpoints bypass RLS via default connection.

-- ============================================================================
-- USER TABLE
-- ============================================================================
-- Users can only see and update their own profile
-- Better Auth manages user creation via admin connection

ALTER TABLE "user" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "users_select_own" ON "user" FOR SELECT TO authenticated USING (id::text = rls.user_id());
CREATE POLICY "users_update_own" ON "user" FOR UPDATE TO authenticated USING (id::text = rls.user_id()) WITH CHECK (id::text = rls.user_id());

-- Anon users cannot see any user data
-- (No policy = no access for anon role)

-- ============================================================================
-- ACCOUNT TABLE
-- ============================================================================
-- Accounts contain sensitive auth data (tokens, passwords)
-- Users can only see their own accounts
-- Better Auth manages account creation/updates via admin connection

ALTER TABLE "account" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "accounts_select_own" ON "account" FOR SELECT TO authenticated USING (user_id::text = rls.user_id());
CREATE POLICY "accounts_delete_own" ON "account" FOR DELETE TO authenticated USING (user_id::text = rls.user_id());

-- No INSERT/UPDATE for authenticated users - Better Auth handles this

-- ============================================================================
-- VERIFICATION TABLE
-- ============================================================================
-- Verification tokens are managed by Better Auth only
-- No user access needed - all operations go through admin connection

ALTER TABLE "verification" ENABLE ROW LEVEL SECURITY;

-- No policies for verification table
-- All access is via Better Auth's admin connection

-- ============================================================================
-- SUBSCRIPTION TABLE
-- ============================================================================
-- Users can only see their own subscription
-- Subscription management is done via billing layer with admin connection

ALTER TABLE "subscription" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "subscription_select_own" ON "subscription" FOR SELECT TO authenticated USING (reference_id = rls.user_id());

-- No INSERT/UPDATE/DELETE for authenticated users
-- Subscription changes go through billing APIs with admin connection

-- ============================================================================
-- FILE TABLE
-- ============================================================================
-- Users can only access their own files

ALTER TABLE "file" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "files_select_own" ON "file" FOR SELECT TO authenticated USING (uploaded_by::text = rls.user_id());
CREATE POLICY "files_insert_own" ON "file" FOR INSERT TO authenticated WITH CHECK (uploaded_by::text = rls.user_id());
CREATE POLICY "files_update_own" ON "file" FOR UPDATE TO authenticated USING (uploaded_by::text = rls.user_id()) WITH CHECK (uploaded_by::text = rls.user_id());
CREATE POLICY "files_delete_own" ON "file" FOR DELETE TO authenticated USING (uploaded_by::text = rls.user_id());

-- ============================================================================
-- AUDIT_LOG TABLE
-- ============================================================================
-- Users can only see their own audit logs
-- System can insert audit logs for any user (via admin connection)

ALTER TABLE "audit_log" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "audit_select_own" ON "audit_log" FOR SELECT TO authenticated USING (user_id::text = rls.user_id());

-- No INSERT/UPDATE/DELETE for authenticated users
-- Audit logs are written via admin connection only

-- ============================================================================
-- SUMMARY OF RLS POLICIES
-- ============================================================================
-- 
-- Table          | SELECT | INSERT | UPDATE | DELETE | Notes
-- ---------------|--------|--------|--------|--------|---------------------------
-- user           | own    | -      | own    | -      | Better Auth manages create
-- account        | own    | -      | -      | own    | Better Auth manages create/update
-- verification   | -      | -      | -      | -      | Better Auth only
-- subscription   | own    | -      | -      | -      | Billing layer manages
-- file           | own    | own    | own    | own    | Full user control
-- audit_log      | own    | -      | -      | -      | System writes only
--
-- Legend:
-- own = user can access their own rows only
-- -   = no access (managed by admin connection)
