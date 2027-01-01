import { and, gte, inArray, like, lt, sql } from 'drizzle-orm'
import { platformSetting, whatsappStop } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { contactHash } from '~~/server/utils/whatsapp'
import { retentionEras } from '../../../booking/server/utils/retentionPeriods'
import { retentionCutoff } from '../../../booking/shared/utils/retention'
import type { IdPair } from '../../shared/utils/webhookNotice'

/**
 * Which number an id of Meta's belongs to (#1350, D520). Somebody with a
 * username can hide their number: what they write then comes under Meta's id
 * for them alone, while we write to their number. A notice that carries both
 * says they're one person, so STOP and START count for both. Both are kept as
 * keyed hashes, a row for each id in the settings table, until the pair hasn't
 * been seen for as long as a guest's details are kept, and longer while either
 * side of it has a STOP.
 */
const PREFIX = 'whatsapp.id:'
const ours = like(platformSetting.key, `${PREFIX}%`)
const numberOf = sql<string>`${platformSetting.value} ->> 'number'`
/** A STOP is kept for good, so the pair behind it is too: without it their START, under the id alone, would clear only the id */
const noStop = sql`not exists (select 1 from ${whatsappStop} where ${whatsappStop.contactHash} in (${numberOf}, substr(${platformSetting.key}, ${PREFIX.length + 1}::int)))`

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
export async function sameContact(contacts: string[], db: Pick<ReturnType<typeof getAdminDB>, 'select'> = getAdminDB()): Promise<string[]> {
  const given = [...new Set(contacts.map(c => contactHash(c)))]
  const behind = await db.select({ number: numberOf }).from(platformSetting).where(inArray(platformSetting.key, given.map(h => PREFIX + h)))
  const numbers = [...new Set([...given, ...behind.map(r => r.number)])]
  const ids = await db.select({ key: platformSetting.key }).from(platformSetting).where(and(ours, inArray(numberOf, numbers)))
  return [...new Set([...numbers, ...ids.map(r => r.key.slice(PREFIX.length))])]
}

/**
 * Forgetting a guest (D125): the link between their number and Meta's id goes, unless they said STOP, which stays and needs it. `hashes` are
 * all of theirs (`sameContact()`): a pair a notice brings meanwhile stays, since what is under its id hasn't been forgotten
 */
export async function forgetIdPairs(hashes: string[], db: Pick<ReturnType<typeof getAdminDB>, 'delete'> = getAdminDB()): Promise<void> {
  if (!hashes.length) return
  await db.delete(platformSetting).where(and(ours, noStop, inArray(platformSetting.key, hashes.map(h => PREFIX + h))))
}

/** The daily clear-out: a pair no notice has carried for the months a guest's details were kept when it was last seen (#664, D282). Returns how many went */
export async function deleteOldIdPairs(now = new Date()): Promise<number> {
  let deleted = 0
  for (const e of await retentionEras()) {
    const cutoff = new Date(`${retentionCutoff(now.toISOString().slice(0, 10), e.rules.guestMonths)}T00:00:00Z`)
    const gone = await getAdminDB().delete(platformSetting).where(and(
      ours, noStop, lt(platformSetting.updatedAt, cutoff),
      e.from ? gte(platformSetting.updatedAt, e.from) : undefined,
      e.to ? lt(platformSetting.updatedAt, e.to) : undefined
    )).returning({ key: platformSetting.key })
    deleted += gone.length
  }
  return deleted
}
