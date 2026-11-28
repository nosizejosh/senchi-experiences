CREATE TABLE "processed_webhook" (
	"id" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"provider" text NOT NULL,
	"event_type" text NOT NULL,
	"payload" jsonb,
	"processed_at" timestamp DEFAULT now() NOT NULL
);

-- Create unique index on event_id + provider for fast duplicate lookups
CREATE UNIQUE INDEX "processed_webhook_event_provider_idx" ON "processed_webhook" ("event_id", "provider");

-- Create index on processed_at for cleanup queries
CREATE INDEX "processed_webhook_processed_at_idx" ON "processed_webhook" ("processed_at");

-- Enable RLS on processed_webhook table
ALTER TABLE "processed_webhook" ENABLE ROW LEVEL SECURITY;

-- RLS Policy: Only service role can access this table
-- This table is for server-side webhook processing only, no user access needed
-- Using service_role check ensures only backend can read/write
CREATE POLICY "processed_webhook_service_only" ON "processed_webhook"
    FOR ALL
    USING (
        -- Allow access only to service role (backend operations)
        -- Regular users and anon should never access this table
        current_setting('role', true) = 'service_role'
        OR current_setting('role', true) = 'postgres'
    )
    WITH CHECK (
        current_setting('role', true) = 'service_role'
        OR current_setting('role', true) = 'postgres'
    );

-- Grant necessary permissions to postgres role (used by Drizzle)
GRANT ALL ON "processed_webhook" TO postgres;
