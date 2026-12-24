CREATE TABLE "message_log" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"line_id" uuid,
	"audience" text NOT NULL,
	"kind" text NOT NULL,
	"subject" text NOT NULL,
	"channel" text NOT NULL,
	"template" text,
	"status" text DEFAULT 'sending' NOT NULL,
	"provider_id" text,
	"to_hash" text,
	"error" text,
	"error_code" integer,
	"retry" boolean DEFAULT false NOT NULL,
	"cover_text" text,
	"cover" text,
	"sent_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "message_log_once" UNIQUE("kind","subject","channel"),
	CONSTRAINT "message_log_audience_check" CHECK ("message_log"."audience" in ('guest', 'partner')),
	CONSTRAINT "message_log_channel_check" CHECK ("message_log"."channel" in ('whatsapp', 'sms', 'email')),
	CONSTRAINT "message_log_status_check" CHECK ("message_log"."status" in ('sending', 'sent', 'delivered', 'read', 'unclear', 'held', 'failed', 'no_address', 'not_configured'))
);
--> statement-breakpoint
CREATE TABLE "whatsapp_chat" (
	"id" uuid PRIMARY KEY NOT NULL,
	"contact" text NOT NULL,
	"contact_hash" text NOT NULL,
	"organization_id" uuid,
	"state" text DEFAULT 'concierge' NOT NULL,
	"reason" text,
	"waiting_since" timestamp with time zone,
	"told_at" timestamp with time zone,
	"misses" integer DEFAULT 0 NOT NULL,
	"conversation_id" uuid,
	"messages" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"last_guest_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "whatsapp_chat_contact_hash_unique" UNIQUE("contact_hash"),
	CONSTRAINT "whatsapp_chat_state_check" CHECK ("whatsapp_chat"."state" in ('concierge', 'person'))
);
--> statement-breakpoint
CREATE TABLE "whatsapp_event" (
	"id" uuid PRIMARY KEY NOT NULL,
	"event_key" text NOT NULL,
	"data" jsonb,
	"state" text DEFAULT 'received' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"note" text,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	CONSTRAINT "whatsapp_event_event_key_unique" UNIQUE("event_key"),
	CONSTRAINT "whatsapp_event_state_check" CHECK ("whatsapp_event"."state" in ('received', 'processed', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "whatsapp_stop" (
	"contact_hash" text PRIMARY KEY NOT NULL,
	"stopped_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "message_log" ADD CONSTRAINT "message_log_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_log" ADD CONSTRAINT "message_log_line_id_booking_line_id_fk" FOREIGN KEY ("line_id") REFERENCES "public"."booking_line"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_log" ADD CONSTRAINT "message_log_booking_same_org_fk" FOREIGN KEY ("booking_id","organization_id") REFERENCES "public"."booking"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_chat" ADD CONSTRAINT "whatsapp_chat_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_chat" ADD CONSTRAINT "whatsapp_chat_conversation_id_concierge_conversation_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."concierge_conversation"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "message_log_booking_idx" ON "message_log" USING btree ("booking_id");--> statement-breakpoint
CREATE INDEX "message_log_provider_idx" ON "message_log" USING btree ("provider_id") WHERE "message_log"."provider_id" is not null;--> statement-breakpoint
CREATE INDEX "message_log_to_idx" ON "message_log" USING btree ("to_hash","created_at");--> statement-breakpoint
CREATE INDEX "message_log_cover_idx" ON "message_log" USING btree ("updated_at") WHERE "message_log"."cover_text" is not null;--> statement-breakpoint
CREATE INDEX "whatsapp_chat_waiting_idx" ON "whatsapp_chat" USING btree ("organization_id","waiting_since") WHERE "whatsapp_chat"."state" = 'person';--> statement-breakpoint
CREATE INDEX "whatsapp_chat_last_idx" ON "whatsapp_chat" USING btree ("last_guest_at");--> statement-breakpoint
CREATE INDEX "whatsapp_event_state_idx" ON "whatsapp_event" USING btree ("state","received_at");--> statement-breakpoint
ALTER TABLE "message_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "whatsapp_chat" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "whatsapp_event" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "whatsapp_stop" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT ALL ON "message_log", "whatsapp_chat", "whatsapp_event", "whatsapp_stop" TO postgres;
