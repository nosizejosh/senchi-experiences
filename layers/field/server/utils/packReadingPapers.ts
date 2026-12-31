import { and, eq, ne } from 'drizzle-orm'
import { fieldPhoto, fieldVerify } from '~~/server/database/schema'
import { trace } from '../../../activity/server/utils/trace'
import { ghanaToday } from '../../../booking/shared/utils/cancel'
import { AI_REFUSALS } from '../../../concierge/shared/utils/aiDesks'
import { askDesk } from '../../../concierge/server/utils/aiGateway'
import { photoToShow } from '../../../concierge/server/utils/deskCall'
import { readFieldPhoto } from '../../../files/server/utils/fieldPhoto'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { siteBrand } from '../../../themes/shared/utils/siteBrand'
import { isPaperDay, PAPER_YEARS, paperTooFar, readPaperLines, type PackPaper, type PaperRead } from '../../shared/utils/packReadingPapers'
import { VERIFY_RULES } from '../../shared/utils/verifyRules'
import { act } from './verify'

/**
 * The kind of a paper and the day it runs out, read off its photo by the
 * Supply desk (#1104, D489). A suggestion kept beside the photo: it is no
 * date of ours until a person who looked at the photo confirms it, which is
 * the only thing that writes `paper` and `expires_on`. The photo goes to the
 * desk as someone else's, with no tool (D437, D488), and only what
 * `readPaperLines()` knows comes back.
 */
export type PaperAnswer = { reading: PaperRead } | { why: string, /** Left for a person in System → AI desks */ task: boolean }

const OPEN = ['call', 'test', 'passed'] as const
type Tx = Parameters<Parameters<typeof act>[3]>[0]
async function paperOf(tx: Tx, prospectId: string, photoId: string) {
  const [p] = await tx.select().from(fieldPhoto).where(and(eq(fieldPhoto.id, photoId), eq(fieldPhoto.prospectId, prospectId), ne(fieldPhoto.kind, 'photo'))).limit(1)
  if (!p) throw createError({ statusCode: 404, statusMessage: 'That photo isn\'t in the pack any more. Reload the page.' })
  return p
}

/** Nothing is read or written down until 82Brands turns it on */
async function mustBeOn() {
  if ((await rulesNow(VERIFY_RULES)).papersKept !== 'on') throw createError({ statusCode: 409, statusMessage: 'Papers aren\'t written down here now. It is a setting under Packs to check.' })
}

export async function readPaper(by: string, id: string, photoId: string): Promise<PaperAnswer> {
  await mustBeOn()
  const p = await act(by, id, [...OPEN], async (tx, { r }) => await paperOf(tx, r.prospectId, photoId))
  if (!p.deskMayRead) return { why: 'They gave us this one while our privacy notice said papers are never sent to an AI company. Read it yourself.', task: false }
  const bytes = await readFieldPhoto(p)
  const photo = bytes && photoToShow(bytes)
  if (!photo) return { why: 'The photo isn\'t in the store. Ask the scout for it again.', task: false }
  // Asked with nothing locked: a model can take many seconds
  const answer = await askDesk({
    desk: 'supply',
    prompt: 'supply.paper',
    context: { siteName: siteBrand().name, today: ghanaToday() },
    history: [{ role: 'user', text: 'Write the four lines for this paper.' }],
    outside: [{ what: `a paper a scout photographed, added as ${p.kind === 'insurance' ? 'insurance' : 'a licence'}`, photo }],
    tools: [],
    exec: async () => JSON.stringify({ refused: 'There are no tools here.' }),
    about: { type: 'field_prospect', id: p.prospectId }
  }).catch((e: Error & { task?: string | null }) => {
    console.error(`[pack-reading] the desk failed on a paper: ${String(e.message ?? e).split('\n')[0]!.slice(0, 160)}`)
    return { failed: true as const, task: e.task ?? null }
  })
  if ('failed' in answer) return { why: 'It didn\'t answer. Try again in a minute, or read it yourself.', task: !!answer.task }
  if (answer.refused) return { why: `The Supply desk can't: ${AI_REFUSALS[answer.refused]} Read it yourself.`, task: !!answer.task }
  const reading = readPaperLines(answer.reply ?? '')
  if (!reading) return { why: 'Its answer couldn\'t be understood. Try again, or read it yourself.', task: !!answer.task }
  await act(by, id, [...OPEN], async (tx, { r }) => {
    await paperOf(tx, r.prospectId, photoId)
    await tx.update(fieldPhoto).set({ reading, readAt: new Date() }).where(eq(fieldPhoto.id, photoId))
    await trace({ action: 'prospect.paper_read', subject: { type: 'field_prospect', id: r.prospectId }, userId: by, facts: { desk: 'supply', kind: p.kind, photo: photoId } }, tx)
  })
  return { reading }
}

/** What a person says the paper is and its last day, having looked at the photo; null when it shows none */
export async function confirmPaper(by: string, id: string, photoId: string, said: { paper: PackPaper, expiresOn: string | null }, /** When what the page showed was confirmed; null for not yet */ seen: string | null) {
  await mustBeOn()
  if (said.expiresOn && !isPaperDay(said.expiresOn)) throw createError({ statusCode: 422, statusMessage: 'That isn\'t a day. Write it as it is on the paper.' })
  if (said.expiresOn && paperTooFar(said.expiresOn, ghanaToday())) throw createError({ statusCode: 422, statusMessage: `That is more than ${PAPER_YEARS} years away: check the year.` })
  return await act(by, id, [...OPEN], async (tx, { r }) => {
    const p = await paperOf(tx, r.prospectId, photoId)
    if ((p.confirmedAt?.toISOString() ?? null) !== seen) throw createError({ statusCode: 409, statusMessage: 'Somebody wrote this one down meanwhile. This is what it says now.', data: { reason: 'moved' } })
    const at = new Date()
    await tx.update(fieldPhoto).set({ ...said, confirmedAt: at, confirmedBy: by }).where(eq(fieldPhoto.id, photoId))
    // Somebody still works on this business: its time to be cleared counts from here (#1139)
    await tx.update(fieldVerify).set({ updatedAt: at }).where(eq(fieldVerify.id, id))
    await trace({ action: 'prospect.paper_confirmed', subject: { type: 'field_prospect', id: r.prospectId }, userId: by, facts: { kind: p.kind, photo: photoId } }, tx)
    return { ok: true }
  })
}
