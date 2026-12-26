-- WhatsApp is noted beside SMS and email on a split payer's reminder (#830, D373). The check is dropped only to come back wider: every row passes it
ALTER TABLE "payer_reminder" DROP CONSTRAINT "payer_reminder_channel_check";--> statement-breakpoint
ALTER TABLE "payer_reminder" ADD CONSTRAINT "payer_reminder_channel_check" CHECK ("payer_reminder"."channel" in ('email', 'sms', 'whatsapp'));
