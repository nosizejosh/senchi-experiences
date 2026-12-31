import { randomInt, timingSafeEqual } from 'node:crypto'
import { and, eq, gt, isNotNull, lt, sql } from 'drizzle-orm'
import { partnerAgreement } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { gsmText, sendSms } from '~~/server/utils/sms'
import { trace } from '../../../activity/server/utils/trace'
import { receiptSettings } from '../../../booking/shared/utils/receipt'
import { phoneEnding, signerName, tickedAll, type AgreementLine } from '../../shared/utils/agreement'
import { AGREEMENT_TEXTS } from '../../shared/utils/agreementText'
import { agreementOf, changedSince, codeHash, endAgreements, hasNumber, isIntact, isOurNumber, packRulesNow, signingNow, signingOff, signRefusal, versionOpen, type AgreementRow } from './agreement'

/**
 * The partner's side (#1105, D505): read it, tick each line, type a name and
 * confirm with a code. Whoever has the link can read it while it is open;
 * only a code sent to the partner's own number signs it. That number is the
 * one the agreement was made with: no request can name another.
 */
const TRIES = 5
const GAP_MS = 60_000
const notFound = () => signRefusal(404, 'This link doesn\'t open anything.')

export interface SignView {
  state: 'open' | 'late' | 'signed' | 'countersigned' | 'ended' | 'off'
  party?: string
  seller: string
  draft?: boolean
  body?: string
  schedule?: AgreementLine[]
  /** The last three digits of the number the code goes to */
  ending?: string
  /** Did a code go out that may still work? */
  codeSent?: boolean
}
async function rowOf(token: string): Promise<AgreementRow> {
  const id = agreementOf(token, 'sign')
  const [a] = id ? await getAdminDB().select().from(partnerAgreement).where(eq(partnerAgreement.id, id)).limit(1) : []
  if (!a) throw notFound()
  return a
}

/** What the page shows. The words and the prices only while it can be signed: a link lying about in a phone's history says no more than that it was */
export async function signView(token: string): Promise<SignView> {
  const a = await rowOf(token)
  const seller = receiptSettings().sellerName
  if (a.status === 'signed' || a.status === 'countersigned') return { state: a.status, seller, ending: phoneEnding(a.phone) }
  if (a.status === 'void') return { state: 'ended', seller }
  if (!(await signingNow()).open || !versionOpen(a.version)) return { state: 'off', seller }
  if (a.opensUntil <= new Date()) return { state: 'late', seller }
  if (await changedSince(a, await packRulesNow())) return { state: 'ended', seller }
  return { state: 'open', seller, party: a.party, draft: AGREEMENT_TEXTS[a.version]?.draft ?? true, body: a.body, schedule: a.schedule, ending: phoneEnding(a.phone), codeSent: !!a.codeUntil && a.codeUntil > new Date() && a.codeTries < TRIES }
}

/** Still open, unchanged, and theirs alone to sign, or why not. One that changed ends */
async function openRow(token: string): Promise<AgreementRow> {
  const a = await rowOf(token)
  if (!(await signingNow()).open || !versionOpen(a.version)) throw signingOff()
  if (a.status === 'signed' || a.status === 'countersigned') throw signRefusal(409, 'You have signed this already.', 'signed')
  if (a.status === 'void' || a.opensUntil <= new Date()) throw signRefusal(409, 'This link has ended. Ask for a new one.', 'ended')
  if (await changedSince(a, await packRulesNow())) {
    await endAgreements(getAdminDB(), [a.id], 'changed')
    await trace({ action: 'agreement.ended', subject: { type: 'field_prospect', id: a.prospectId }, facts: { agreement: a.id, why: 'changed', was: 'open' } })
    throw signRefusal(409, 'Something in it changed since this link was made. Ask for a new one.', 'ended')
  }
  // Whoever brought them has a number with us, or we couldn't say the code didn't go there
  if (!await hasNumber(a.scoutId)) throw signRefusal(409, 'We need the scout\'s own number first. Ask them to ring us.', 'scout')
  if (await isOurNumber(a.phone)) {
    await trace({ action: 'agreement.refused', subject: { type: 'field_prospect', id: a.prospectId }, outcome: 'failure', facts: { agreement: a.id, why: 'our_number' } })
    throw signRefusal(409, 'The number we have for you is one of ours. The scout has to put your own there first.', 'number')
  }
  if (!isIntact(a)) throw signRefusal(409, 'We can\'t read this one. Ask for a new link.', 'ended')
  return a
}

/** Texts a code to the partner's own number, through the outbox. Nothing keeps it but a keyed hash */
export async function sendSignCode(token: string): Promise<{ sent: true, ending: string }> {
  const a = await openRow(token)
  const { rules } = await signingNow()
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  // Counted before it goes, in one statement: taps at once are one text
  const [claimed] = await getAdminDB().update(partnerAgreement)
    .set({ codeHash: codeHash(a.id, code), codeUntil: new Date(Date.now() + rules.codeMinutes * 60_000), codeTries: 0, codesSent: sql`${partnerAgreement.codesSent} + 1`, codeSentAt: new Date() })
    .where(and(eq(partnerAgreement.id, a.id), eq(partnerAgreement.status, 'open'), lt(partnerAgreement.codesSent, rules.codes), sql`(${partnerAgreement.codeSentAt} is null or ${partnerAgreement.codeSentAt} < now() - ${`${GAP_MS} milliseconds`}::interval)`))
    .returning({ id: partnerAgreement.id })
  if (!claimed) {
    throw a.codesSent >= rules.codes ? signRefusal(429, 'That is every code this link can send. Ask for a new link.', 'codes') : signRefusal(429, 'We sent one just now. Give it a minute, then ask again.', 'soon')
  }
  const r = await sendSms(a.phone, gsmText(`${code} signs your agreement with ${receiptSettings().sellerName}. Read it first, then type this yourself. It works for ${rules.codeMinutes} minutes.`), 'Agreement code')
  const sent = r.status === 'sent' || r.status === 'unclear'
  // Nothing went, so it isn't one of the link's codes and the page doesn't ask for it. The minute's wait stays
  if (!sent) await getAdminDB().update(partnerAgreement).set({ codeHash: null, codeUntil: null, codesSent: sql`greatest(${partnerAgreement.codesSent} - 1, 0)` }).where(and(eq(partnerAgreement.id, a.id), eq(partnerAgreement.codeHash, codeHash(a.id, code))))
  await trace({ action: 'agreement.code_sent', subject: { type: 'field_prospect', id: a.prospectId }, outcome: sent ? 'success' : 'failure', facts: { agreement: a.id, sms: r.status } })
  if (!sent) throw signRefusal(503, r.status === 'held' ? 'This test site only texts our own team, so no code went.' : 'We couldn\'t text you just now. Try again in a minute.', 'not_sent')
  return { sent: true, ending: phoneEnding(a.phone) }
}

/** Signs it, once: every line ticked, a name typed, and the code from their own phone */
export async function signAgreement(token: string, given: { name: string, ticked: string[], code: string, on: 'scout' | 'own' }): Promise<{ state: 'signed' }> {
  const a = await openRow(token)
  const name = signerName(given.name)
  if (!name) throw signRefusal(422, 'Type your full name, as you sign it.', 'name')
  if (!tickedAll(a.schedule, given.ticked)) throw signRefusal(422, 'Tick each line of the schedule first.', 'ticks')
  const db = getAdminDB()
  // Each try is counted before the code is looked at, in one statement, so guesses sent at once can't pass the limit
  const [tried] = await db.update(partnerAgreement).set({ codeTries: sql`${partnerAgreement.codeTries} + 1` })
    .where(and(eq(partnerAgreement.id, a.id), eq(partnerAgreement.status, 'open'), isNotNull(partnerAgreement.codeHash), gt(partnerAgreement.codeUntil, sql`now()`), gt(partnerAgreement.opensUntil, sql`now()`), lt(partnerAgreement.codeTries, TRIES)))
    .returning({ hash: partnerAgreement.codeHash, tries: partnerAgreement.codeTries })
  if (!tried) throw signRefusal(409, 'That code has run out. Ask for a new one.', 'code_over')
  if (!timingSafeEqual(Buffer.from(tried.hash!, 'hex'), Buffer.from(codeHash(a.id, given.code), 'hex'))) {
    await trace({ action: 'agreement.code_wrong', subject: { type: 'field_prospect', id: a.prospectId }, outcome: 'failure', facts: { agreement: a.id, items: tried.tries } })
    throw signRefusal(422, tried.tries >= TRIES ? 'That code isn\'t right, and it has run out. Ask for a new one.' : 'That code isn\'t right. Look at the text again.', tried.tries >= TRIES ? 'code_over' : 'code')
  }
  await db.transaction(async (tx) => {
    const [done] = await tx.update(partnerAgreement).set({ status: 'signed', signedName: name, ticked: a.schedule.map(l => l.key), signedAt: new Date(), signedOn: given.on, codeHash: null, codeUntil: null })
      .where(and(eq(partnerAgreement.id, a.id), eq(partnerAgreement.status, 'open'), eq(partnerAgreement.codeHash, tried.hash!))).returning({ id: partnerAgreement.id })
    if (!done) throw signRefusal(409, 'You have signed this already.', 'signed')
    await trace({ action: 'agreement.signed', subject: { type: 'field_prospect', id: a.prospectId }, facts: { agreement: a.id, version: Number(a.version), from: given.on === 'scout' ? 'scout' : 'partner' } }, tx)
  })
  return { state: 'signed' }
}
