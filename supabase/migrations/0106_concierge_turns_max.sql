-- #714, D321: the new check goes on before the old one comes off, so there is no moment without one
ALTER TABLE "concierge_conversation" ADD CONSTRAINT "concierge_conversation_turns_max_check" CHECK ("concierge_conversation"."turns" >= 0 and "concierge_conversation"."turns" <= 50);--> statement-breakpoint
ALTER TABLE "concierge_conversation" DROP CONSTRAINT "concierge_conversation_turns_check";
