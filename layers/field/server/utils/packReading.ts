import { eq } from 'drizzle-orm'
import { fieldVerify } from '~~/server/database/schema'
import { trace } from '../../../activity/server/utils/trace'
import { AI_REFUSALS } from '../../../concierge/shared/utils/aiDesks'
import { askDesk } from '../../../concierge/server/utils/aiGateway'
import { siteBrand } from '../../../themes/shared/utils/siteBrand'
import { readDraftLines, writesPrice, type ListingDraft } from '../../shared/utils/packReading'
import { act } from './verify'

/**
 * The Supply desk drafts a listing from the partner's words, as the scout
 * wrote them down (#1104, D457). A suggestion and nothing more: it is kept on
 * the pack's row for a person to read, and no product, price or answer is
 * changed by it. The words go to the desk as someone else's (D437), with no
 * tool; the pack's rates don't go at all. A draft that holds a price isn't kept.
 */
export type Drafted = { draft: ListingDraft } | { why: string, /** Left for a person in System → AI desks */ task: boolean }

const sold = () => createError({ statusCode: 409, statusMessage: 'It is in Catalogue already.', data: { reason: 'moved' } })
export async function draftListing(by: string, id: string): Promise<Drafted> {
  const { words, included, prospectId } = await act(by, id, ['passed'], async (_tx, { r, pack }) => {
    if (r.listedAt) throw sold()
    return { words: pack.words, included: pack.included, prospectId: r.prospectId }
  })
  if (!words) throw createError({ statusCode: 422, statusMessage: 'The scout didn\'t write down their words, so there is nothing to draft from.' })
  // Asked with nothing locked: a model can take many seconds
  const answer = await askDesk({
    desk: 'supply',
    prompt: 'supply.listing',
    context: { siteName: siteBrand().name, today: new Date().toISOString().slice(0, 10) },
    history: [{ role: 'user', text: 'Draft the five lines from what the partner said.' }],
    outside: [{ what: 'the pack\'s own list of what is included', text: included.join('\n') || 'nothing yet' }, { what: 'what the partner said, as a scout wrote it down', text: words }],
    tools: [],
    exec: async () => JSON.stringify({ refused: 'There are no tools here.' }),
    about: { type: 'field_prospect', id: prospectId }
  }).catch((e: Error & { task?: string | null }) => {
    console.error(`[pack-reading] the desk failed: ${String(e.message ?? e).split('\n')[0]!.slice(0, 160)}`)
    return { failed: true as const, task: e.task ?? null }
  })
  if ('failed' in answer) return { why: 'It didn\'t answer. Try again in a minute, or write it yourself.', task: !!answer.task }
  if (answer.refused) return { why: `The Supply desk can't: ${AI_REFUSALS[answer.refused]} Write it yourself.`, task: !!answer.task }
  const draft = readDraftLines(answer.reply ?? '')
  if (!draft) return { why: 'Its answer couldn\'t be read as a listing. Try again, or write it yourself.', task: !!answer.task }
  if (writesPrice(draft)) return { why: 'It wrote a price, so it isn\'t shown: the price is the pack\'s alone. Try again, or write it yourself.', task: false }
  await act(by, id, ['passed'], async (tx, { r }) => {
    if (r.listedAt) throw sold()
    await tx.update(fieldVerify).set({ draft, draftedAt: new Date() }).where(eq(fieldVerify.id, id))
    await trace({ action: 'prospect.listing_drafted', subject: { type: 'field_prospect', id: r.prospectId }, userId: by, facts: { desk: 'supply' } }, tx)
  })
  return { draft }
}
