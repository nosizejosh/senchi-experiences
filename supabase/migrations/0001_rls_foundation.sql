-- Migration: RLS Foundation
-- Creates roles and helper functions for Row-Level Security.
-- Uses schema 'rls' (not 'auth') to avoid conflict with Supabase's built-in auth schema.
--
-- This migration establishes the foundation for RLS with Better Auth:
-- 1. Creates 'authenticated' and 'anon' roles (if not exist)
-- 2. Creates 'rls' schema for RLS helper functions
-- 3. Creates SECURITY DEFINER functions with search_path protection
--
-- Session variables are set by the application before queries:
--   set_config('request.jwt.claim.sub', <user_id>, true)
--   set_config('request.jwt.claim.role', <role>, true)
--   SET LOCAL ROLE authenticated;

-- ============================================================================
-- STEP 1: Create roles for RLS
-- ============================================================================
-- These roles are used in RLS policies with the TO clause
-- 'authenticated' = logged-in users
-- 'anon' = unauthenticated/anonymous users

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO authenticated, anon;

CREATE SCHEMA IF NOT EXISTS rls;
GRANT USAGE ON SCHEMA rls TO authenticated, anon;

CREATE OR REPLACE FUNCTION rls.user_id() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = rls, pg_temp
AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '');
$$;

CREATE OR REPLACE FUNCTION rls.user_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = rls, pg_temp
AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.role', true), '');
$$;

CREATE OR REPLACE FUNCTION rls.user_email() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = rls, pg_temp
AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.email', true), '');
$$;

CREATE OR REPLACE FUNCTION rls.org_id() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = rls, pg_temp
AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.org_id', true), '');
$$;

CREATE OR REPLACE FUNCTION rls.jwt() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = rls, pg_temp
AS $$
  SELECT COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
$$;

CREATE OR REPLACE FUNCTION rls.is_authenticated() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = rls, pg_temp
AS $$
  SELECT rls.user_id() IS NOT NULL AND rls.user_id() != '';
$$;

-- ============================================================================
-- EXTENSIBILITY: Advanced Helper Functions
-- ============================================================================
-- These functions provide additional capabilities for fine-grained access control

-- Check if user has a specific permission claim in JWT
-- Usage: USING (rls.has_permission('projects:write'))
CREATE OR REPLACE FUNCTION rls.has_permission(permission text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = rls, pg_temp
AS $$
  SELECT COALESCE(
    (rls.jwt() -> 'permissions')::jsonb ? permission,
    false
  );
$$;

COMMENT ON FUNCTION rls.has_permission(text) IS 
'Checks if the current user has a specific permission in their JWT claims.
Expects JWT to contain a "permissions" array.
Returns false if permissions claim is missing or permission not found.';

-- Check if user is a system administrator (cross-organization admin)
-- Usage: USING (rls.is_system_admin())
CREATE OR REPLACE FUNCTION rls.is_system_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = rls, pg_temp
AS $$
  SELECT COALESCE(
    (rls.jwt() ->> 'is_system_admin')::boolean,
    false
  );
$$;

COMMENT ON FUNCTION rls.is_system_admin() IS 
'Checks if the current user is a system administrator.
System admins typically have cross-organization access.
Returns false if is_system_admin claim is missing.';

-- Get custom user metadata from JWT
-- Usage: SELECT rls.get_user_metadata('department')
CREATE OR REPLACE FUNCTION rls.get_user_metadata(key text) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = rls, pg_temp
AS $$
  SELECT rls.jwt() -> 'user_metadata' ->> key;
$$;

COMMENT ON FUNCTION rls.get_user_metadata(text) IS 
'Extracts custom user metadata from JWT claims.
Expects JWT to contain a "user_metadata" object.
Returns NULL if metadata or key not found.';

-- Check if user has any of the specified roles
-- Usage: USING (rls.has_any_role(ARRAY['admin', 'owner']))
CREATE OR REPLACE FUNCTION rls.has_any_role(roles text[]) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = rls, pg_temp
AS $$
  SELECT rls.user_role() = ANY(roles);
$$;

COMMENT ON FUNCTION rls.has_any_role(text[]) IS 
'Checks if the current user has any of the specified roles.
Useful for policies that allow multiple role types.
Returns false if user_role is NULL.';

-- Get the session expiration timestamp
-- Usage: SELECT rls.session_expires_at()
CREATE OR REPLACE FUNCTION rls.session_expires_at() RETURNS timestamp LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = rls, pg_temp
AS $$
  SELECT to_timestamp((rls.jwt() ->> 'exp')::bigint);
$$;

COMMENT ON FUNCTION rls.session_expires_at() IS 
'Returns the expiration timestamp of the current JWT session.
Useful for audit logging and session management.
Returns NULL if exp claim is missing.';

GRANT EXECUTE ON FUNCTION rls.user_id() TO authenticated, anon;
GRANT EXECUTE ON FUNCTION rls.user_role() TO authenticated, anon;
GRANT EXECUTE ON FUNCTION rls.user_email() TO authenticated, anon;
GRANT EXECUTE ON FUNCTION rls.org_id() TO authenticated, anon;
GRANT EXECUTE ON FUNCTION rls.jwt() TO authenticated, anon;
GRANT EXECUTE ON FUNCTION rls.is_authenticated() TO authenticated, anon;
GRANT EXECUTE ON FUNCTION rls.has_permission(text) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION rls.is_system_admin() TO authenticated, anon;
GRANT EXECUTE ON FUNCTION rls.get_user_metadata(text) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION rls.has_any_role(text[]) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION rls.session_expires_at() TO authenticated, anon;

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'rls_client') THEN
    CREATE USER rls_client WITH LOGIN PASSWORD 'rls_client_dev_password';
  END IF;
END $$;

GRANT authenticated TO rls_client;
GRANT anon TO rls_client;

GRANT USAGE ON SCHEMA public TO rls_client;
GRANT USAGE ON SCHEMA rls TO rls_client;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO rls_client;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO anon;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO rls_client;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

ALTER DEFAULT PRIVILEGES IN SCHEMA public 
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO rls_client;
ALTER DEFAULT PRIVILEGES IN SCHEMA public 
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public 
  GRANT SELECT ON TABLES TO anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public 
  GRANT USAGE, SELECT ON SEQUENCES TO rls_client;
ALTER DEFAULT PRIVILEGES IN SCHEMA public 
  GRANT USAGE, SELECT ON SEQUENCES TO authenticated;
