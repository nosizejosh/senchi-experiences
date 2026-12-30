import { DOOR_WORDS, type Door } from './registry'

/**
 * The hard block (#1089, D88): what is behind a one-way door is done under an
 * approval or not at all, whoever asks and whatever level the rule is at.
 * `perform()` calls it before every action; one-way-doors.test.ts proves it.
 */
export function mustBeApproved(door: Door | null, approvalId: string | null): void {
  if (door && !approvalId) throw createError({ statusCode: 409, statusMessage: `${DOOR_WORDS[door]} waits for somebody to approve it.` })
}
