import type { PgBoss } from 'pg-boss'
import { sweepCovers } from '~~/server/utils/messageLog'
import { whatsappSettings } from '~~/server/utils/whatsapp'
import { coverTimes, runNotices } from '../utils/notices'
import { sendComeBacks } from '../utils/comeBackSend'
import { tellOpenings } from '../utils/openings'
import { deleteOldIdPairs } from '../utils/whatsappIds'
import { deleteOldChats, tellHostsAgain } from '../utils/whatsappChats'
import { CHAT_KEEP_DAYS } from '../../shared/utils/webhookNotice'
import { processEvent, requeueEvents, WHATSAPP_CHAT_QUEUE, WHATSAPP_EVENT_QUEUE, WHATSAPP_SWEEP_QUEUE } from '../utils/whatsappEvents'

const RETENTION_QUEUE = 'whatsapp.retention'
const OPENINGS_QUEUE = 'occasions.opened'

/**
 * WhatsApp's jobs (#43, #507, #61): Meta's notices as they come, the notices
 * and the sweep each minute, and the 30-day clear-out. While WhatsApp is off
 * only the clear-out runs, so switching it off still ends what is kept, and
 * the job that tells people an occasion has opened, by text and email. A setting missing while the switch is on is said once, by name.
 */
export default defineNitroPlugin((nitroApp) => {
  const s = whatsappSettings()
  if (s.enabled && s.missing.length) console.warn(`[whatsapp] NUXT_WHATSAPP_ENABLED is on but these aren't set, so WhatsApp stays off: ${s.missing.join(', ')}`)
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(RETENTION_QUEUE))) await boss.createQueue(RETENTION_QUEUE, { policy: 'singleton' })
      await boss.work(RETENTION_QUEUE, async () => {
        // First, so a failure in the chats' clear-out below can't hold this one up
        const pairs = await deleteOldIdPairs()
        if (pairs) console.log(`[whatsapp] ${pairs} numbers no longer joined to Meta's ids, past the months a guest's details are kept`)
        const r = await deleteOldChats()
        if (r.chats || r.conversations || r.events) console.log(`[whatsapp] ${r.chats} chats, ${r.conversations} of the AI helper's WhatsApp conversations and ${r.events} notices past ${CHAT_KEEP_DAYS} days deleted`)
      })
      await boss.schedule(RETENTION_QUEUE, '47 4 * * *', {}, { tz: 'Africa/Accra', missed: 'once' })
      // With or without WhatsApp: people who asked to hear when an occasion opens (#715)
      if (!(await boss.getQueue(OPENINGS_QUEUE))) await boss.createQueue(OPENINGS_QUEUE, { policy: 'singleton' })
      await boss.work(OPENINGS_QUEUE, async () => {
        for (const l of await tellOpenings()) console.log(`[openings] ${l}`)
      })
      await boss.schedule(OPENINGS_QUEUE, '* * * * *', {}, { tz: 'Africa/Accra' })
      if (!s.on) {
        // Off: a schedule left from when it was on would only fill a queue nobody reads
        if (await boss.getQueue(WHATSAPP_SWEEP_QUEUE)) await boss.unschedule(WHATSAPP_SWEEP_QUEUE)
        return
      }
      // stately: at most one waiting and one running per notice, so the sweep never doubles one in hand
      for (const q of [WHATSAPP_EVENT_QUEUE, WHATSAPP_CHAT_QUEUE]) if (!(await boss.getQueue(q))) await boss.createQueue(q, { policy: 'stately' })
      if (!(await boss.getQueue(WHATSAPP_SWEEP_QUEUE))) await boss.createQueue(WHATSAPP_SWEEP_QUEUE, { policy: 'singleton' })
      for (const q of [WHATSAPP_EVENT_QUEUE, WHATSAPP_CHAT_QUEUE]) {
        await boss.work<{ id: string }>(q, async (jobs) => {
          for (const job of jobs) console.log(`[whatsapp] ${await processEvent(job.data.id)}`)
        })
      }
      await boss.work(WHATSAPP_SWEEP_QUEUE, async () => {
        for (const l of await runNotices()) console.log(`[whatsapp] ${l}`)
        for (const l of await sweepCovers(await coverTimes())) console.log(`[whatsapp] ${l}`)
        await tellHostsAgain()
        const n = await requeueEvents()
        if (n) console.log(`[whatsapp] ${n} notices queued again`)
        // Last, and on its own (#1099): offers never hold up an ask, a call or the text that covers one
        try { for (const l of await sendComeBacks()) console.log(`[whatsapp] ${l}`) }
        catch (err) { console.error(`[whatsapp] come-back messages: ${(err as { cause?: { code?: string } })?.cause?.code ?? (err as Error)?.name}`) }
      })
      await boss.schedule(WHATSAPP_SWEEP_QUEUE, '* * * * *', {}, { tz: 'Africa/Accra' })
    }
    catch (err) {
      console.error('[whatsapp] Could not start the jobs:', err)
    }
  })
})
