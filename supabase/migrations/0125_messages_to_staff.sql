-- message_log keeps the emails to the host's own staff too (#949, D398). The check is dropped only to come back wider: every row passes it
ALTER TABLE "message_log" DROP CONSTRAINT "message_log_audience_check";--> statement-breakpoint
ALTER TABLE "message_log" ADD CONSTRAINT "message_log_audience_check" CHECK ("message_log"."audience" in ('guest', 'partner', 'staff'));