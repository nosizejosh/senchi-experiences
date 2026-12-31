import { usePgBoss } from '~~/server/plugins/pgboss'

export const TIPS_QUEUE = 'tips.outcomes'
export const TIPS_NIGHT_QUEUE = 'tips.retention'

/** Asks the job to look now, after an answer. If it can't be asked, the next hour's run does the same */
export async function lookAtTips() {
  try { await (await usePgBoss()).send(TIPS_QUEUE, {}) }
  catch (e) { console.error(`[tips] the job wasn't asked: ${(e as Error).name}`) }
}
