CREATE TABLE "tip" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"spotter_id" uuid NOT NULL,
	"message_key" text NOT NULL,
	"name" text NOT NULL,
	"category" text,
	"lat" double precision,
	"lng" double precision,
	"contact_phone" text,
	"photo_id" uuid,
	"asking" text,
	"asked_at" timestamp with time zone,
	"partner_id" uuid,
	"atlas_entry_id" uuid,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"verdict" text,
	"judged_at" timestamp with time zone,
	"judged_by" uuid,
	"own_number" boolean DEFAULT false NOT NULL,
	"told_on" date,
	"told_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tip_message_key_unique" UNIQUE("message_key"),
	CONSTRAINT "tip_pin_check" CHECK (("tip"."lat" is null) = ("tip"."lng" is null) and ("tip"."lat" is null or ("tip"."lat" between -90 and 90 and "tip"."lng" between -180 and 180))),
	CONSTRAINT "tip_asking_check" CHECK (("tip"."asking" is null or "tip"."asking" in ('kind', 'place', 'contact')) and ("tip"."asking" is null or "tip"."asked_at" is not null)),
	CONSTRAINT "tip_verdict_check" CHECK (("tip"."verdict" is null or "tip"."verdict" in ('new', 'duplicate', 'wrong', 'own')) and ("tip"."verdict" is null) = ("tip"."judged_at" is null)),
	CONSTRAINT "tip_answered_check" CHECK ("tip"."verdict" is null or ("tip"."asking" is null and "tip"."contact_phone" is null))
);
--> statement-breakpoint
CREATE TABLE "tip_reward" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"tip_id" uuid NOT NULL,
	"spotter_id" uuid NOT NULL,
	"what" text NOT NULL,
	"about" uuid,
	"amount_pesewas" integer NOT NULL,
	"earned_at" timestamp with time zone DEFAULT now() NOT NULL,
	"state" text DEFAULT 'waiting' NOT NULL,
	"waits" text,
	"given_on" date,
	"gift_card_id" uuid,
	"payout_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tip_reward_gift_card_id_unique" UNIQUE("gift_card_id"),
	CONSTRAINT "tip_reward_once" UNIQUE("tip_id","what"),
	CONSTRAINT "tip_reward_about_once" UNIQUE("about","what"),
	CONSTRAINT "tip_reward_what_check" CHECK ("tip_reward"."what" in ('new', 'live', 'booked', 'partner')),
	CONSTRAINT "tip_reward_amount_check" CHECK ("tip_reward"."amount_pesewas" > 0),
	CONSTRAINT "tip_reward_state_check" CHECK ("tip_reward"."state" in ('waiting', 'card', 'cash', 'lapsed') and ("tip_reward"."waits" is null or ("tip_reward"."state" = 'waiting' and "tip_reward"."waits" in ('share', 'month', 'person', 'size')))),
	CONSTRAINT "tip_reward_given_check" CHECK (("tip_reward"."state" in ('card', 'cash')) = ("tip_reward"."given_on" is not null) and ("tip_reward"."state" = 'card') = ("tip_reward"."gift_card_id" is not null) and ("tip_reward"."payout_id" is null or "tip_reward"."state" = 'cash'))
);
--> statement-breakpoint
CREATE TABLE "tip_spotter" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"contact" text,
	"contact_hash" text,
	"credit_name" text,
	"payee_id" uuid,
	"forgotten_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tip_spotter_contact_hash_unique" UNIQUE("contact_hash"),
	CONSTRAINT "tip_spotter_forgotten_check" CHECK (("tip_spotter"."contact" is null) = ("tip_spotter"."contact_hash" is null) and ("tip_spotter"."forgotten_at" is null) = ("tip_spotter"."contact" is not null))
);
--> statement-breakpoint
ALTER TABLE "tip" ADD CONSTRAINT "tip_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tip" ADD CONSTRAINT "tip_spotter_id_tip_spotter_id_fk" FOREIGN KEY ("spotter_id") REFERENCES "public"."tip_spotter"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tip" ADD CONSTRAINT "tip_category_atlas_category_key_fk" FOREIGN KEY ("category") REFERENCES "public"."atlas_category"("key") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tip" ADD CONSTRAINT "tip_partner_id_organization_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."organization"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tip" ADD CONSTRAINT "tip_atlas_entry_id_atlas_entry_id_fk" FOREIGN KEY ("atlas_entry_id") REFERENCES "public"."atlas_entry"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tip" ADD CONSTRAINT "tip_judged_by_user_id_fk" FOREIGN KEY ("judged_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tip" ADD CONSTRAINT "tip_told_by_user_id_fk" FOREIGN KEY ("told_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tip_reward" ADD CONSTRAINT "tip_reward_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tip_reward" ADD CONSTRAINT "tip_reward_tip_id_tip_id_fk" FOREIGN KEY ("tip_id") REFERENCES "public"."tip"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tip_reward" ADD CONSTRAINT "tip_reward_spotter_id_tip_spotter_id_fk" FOREIGN KEY ("spotter_id") REFERENCES "public"."tip_spotter"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tip_reward" ADD CONSTRAINT "tip_reward_gift_card_id_gift_card_id_fk" FOREIGN KEY ("gift_card_id") REFERENCES "public"."gift_card"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tip_reward" ADD CONSTRAINT "tip_reward_payout_id_payout_id_fk" FOREIGN KEY ("payout_id") REFERENCES "public"."payout"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tip_spotter" ADD CONSTRAINT "tip_spotter_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tip_spotter" ADD CONSTRAINT "tip_spotter_payee_id_affiliate_id_fk" FOREIGN KEY ("payee_id") REFERENCES "public"."affiliate"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tip_spotter_idx" ON "tip" USING btree ("spotter_id","received_at");--> statement-breakpoint
CREATE INDEX "tip_waiting_idx" ON "tip" USING btree ("organization_id","received_at") WHERE "tip"."verdict" is null;--> statement-breakpoint
CREATE INDEX "tip_entry_idx" ON "tip" USING btree ("atlas_entry_id");--> statement-breakpoint
CREATE INDEX "tip_reward_state_idx" ON "tip_reward" USING btree ("organization_id","state","earned_at");--> statement-breakpoint
CREATE INDEX "tip_reward_spotter_idx" ON "tip_reward" USING btree ("spotter_id","given_on");--> statement-breakpoint
CREATE INDEX "tip_reward_payout_idx" ON "tip_reward" USING btree ("payout_id");--> statement-breakpoint
CREATE INDEX "tip_spotter_org_idx" ON "tip_spotter" USING btree ("organization_id");--> statement-breakpoint
-- #1110, D507: a spotter's number and what they earn are read by the server alone, for sys-admins. No policy: nobody reads a row through the database.
ALTER TABLE "tip" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "tip_reward" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "tip_spotter" ENABLE ROW LEVEL SECURITY;
