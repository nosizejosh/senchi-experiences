CREATE TABLE "jwks" (
	"id" text PRIMARY KEY NOT NULL,
	"public_key" text NOT NULL,
	"private_key" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"expires_at" timestamp
);

-- ============================================================================
-- RLS for jwks table (Better Auth JWT plugin)
-- ============================================================================
-- This table stores JWT signing keys and should ONLY be accessible via admin connection
-- No user should ever directly access this table

ALTER TABLE "jwks" ENABLE ROW LEVEL SECURITY;

-- No policies = no access for authenticated/anon roles
-- Only postgres superuser (admin connection) can access this table
