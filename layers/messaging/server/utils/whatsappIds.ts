import { and, inArray, like, lt, or, sql } from 'drizzle-orm'
import { platformSetting, whatsappStop } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { contactHash } from '~~/server/utils/whatsapp'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { retentionCutoff } from '../../../booking/shared/utils/retention'
import { RETENTION_RULES } from '../../../booking/shared/utils/retentionRules'
import type { IdPair } from '../../shared/utils/webhookNotice'

/**
 * Which number an id of Meta's belongs to (#1350, D520). Somebody with a
 * username can hide their number: what they write then comes under Meta's id
 * for them alone, while we write to their number. A notice that carries both
 * says they're one person, so STOP and START count for both. Both are kept as
 * keyed hashes, a row for each id in the settings table, until the pair hasn't
 * been seen for as long as a guest's details are kept.
 */
const PREFIX = 'whatsapp.id:'
const ours = like(platformSetting.key, `${PREFIX}%`)
const numberOf = sql<string>`${platformSetting.value} ->> 'number'`

/** Keeps each pair a notice carried. A STOP kept under one of the two before we knew they were one person counts for both from now */
export async function keepIdPairs(pairs: IdPair[]): Promise<void> {
  const db = getAdminDB()
  for (const p of pairs) {
    const number = contactHash(p.number)
    const id = contactHash(p.userId)
    await db.insert(platformSetting).values({ key: PREFIX + id, value: { number } })
      .onConflictDoUpdate({ target: platformSetting.key, set: { value: { number }, updatedAt: new Date() } })
    const [stopped] = await db.select({ hash: whatsappStop.contactHash }).from(whatsappStop).where(inArray(whatsappStop.contactHash, [number, id])).limit(1)
    if (stopped) await db.insert(whatsappStop).values([{ contactHash: number }, { contactHash: id }]).onConflictDoNothing()
  }
}

/** Every hash one person goes by: the contacts given, the number behind any id among them, and every id of those numbers */
export async function sameContact(contacts: string[]): Promise<string[]> {
  const db = getAdminDB()
  const given = [...new Set(contacts.map(c => contactHash(c)))]
  const behind = await db.select({ number: numberOf }).from(platformSetting).where(inArray(platformSetting.key, given.map(h => PREFIX + h)))
  const numbers = [...new Set([...given, ...behind.map(r => r.number)])]
  const ids = await db.select({ key: platformSetting.key }).from(platformSetting).where(and(ours, inArray(numberOf, numbers)))
  return [...new Set([...numbers, ...ids.map(r => r.key.slice(PREFIX.length))])]
}

/** Forgetting a guest (D125): the link between their number and Meta's id goes. A STOP stays, under both */
export async function forgetIdPairs(hashes: string[]): Promise<void> {
  if (!hashes.length) return
  await getAdminDB().delete(platformSetting).where(and(ours, or(inArray(numberOf, hashes), inArray(platformSetting.key, hashes.map(h => PREFIX + h)))))
}

/** The daily clear-out: a pair no notice has carried for the months a guest's details are kept. Returns how many went */
export async function deleteOldIdPairs(now = new Date()): Promise<number> {
  const { guestMonths } = await rulesNow(RETENTION_RULES)
  const cutoff = new Date(`${retentionCutoff(now.toISOString().slice(0, 10), guestMonths)}T00:00:00Z`)
  const gone = await getAdminDB().delete(platformSetting).where(and(ours, lt(platformSetting.updatedAt, cutoff))).returning({ key: platformSetting.key })
  return gone.length
}
