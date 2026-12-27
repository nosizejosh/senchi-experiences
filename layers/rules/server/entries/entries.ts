import { and, desc, eq, gte, isNotNull, isNull, sql } from 'drizzle-orm'
import { organization, ruleEntry, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '../../../activity/server/utils/trace'
import { addDays } from '../../../catalogue/shared/utils/stayDates'
import { cashOn, costsByMonth, entryProblem, monthsIn, spendGaps, type Entry, type EntryKind } from '../../shared/measures/entries'
import { lastDays, monthOf, wholeMonths } from '../../shared/measures/sums'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { RAISING_GROUP } from '../../shared/utils/rulebook'
import { accraToday } from '../measures/series'

/**
 * The entries the money rules need (#1091, D432): kept, corrected, listed,
 * and what is missing. They belong to 82Brands. An entry is ended and never
 * changed, so the list can say what it was, who said so and when.
 */
async function platform(): Promise<string> {
  const [row] = await getAdminDB().select({ id: organization.id }).from(organization).where(eq(organization.isPlatform, true)).limit(1)
  if (!row) throw createError({ statusCode: 503, statusMessage: 'The platform\'s organisation isn\'t there yet' })
  return row.id
}

/** Every entry that counts, up to a day */
export async function liveEntries(upTo: string): Promise<Entry[]> {
  const rows = await getAdminDB().select({ kind: ruleEntry.kind, day: ruleEntry.day, line: ruleEntry.line, campaign: ruleEntry.campaign, amountPesewas: ruleEntry.amountPesewas })
    .from(ruleEntry).innerJoin(organization, eq(organization.id, ruleEntry.organizationId)).where(and(eq(organization.isPlatform, true), isNull(ruleEntry.endedAt), sql`${ruleEntry.day} <= ${upTo}::date`))
  return rows.map(r => ({ ...r, kind: r.kind as EntryKind }))
}

/** Keeps entries, all or none. One already there with the same amount is left; with another it is ended and the new one takes its place */
export async function saveEntries(entries: Entry[], by: { userId: string, how: 'typed' | 'csv' }): Promise<{ added: number, corrected: number, same: number }> {
  const today = accraToday()
  for (const e of entries) {
    const why = entryProblem(e, today)
    if (why) throw createError({ statusCode: 422, statusMessage: why })
  }
  const org = await platform()
  const out = await getAdminDB().transaction(async (tx) => {
    // One save at a time, so two people entering the same month can't each leave a live row
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('rule_entry'))`)
    const n = { added: 0, corrected: 0, same: 0 }
    for (const e of entries) {
      const [was] = await tx.select({ id: ruleEntry.id, amount: ruleEntry.amountPesewas }).from(ruleEntry)
        .where(and(eq(ruleEntry.organizationId, org), eq(ruleEntry.kind, e.kind), eq(ruleEntry.day, e.day), eq(ruleEntry.line, e.line), eq(ruleEntry.campaign, e.campaign), isNull(ruleEntry.endedAt))).limit(1)
      if (was?.amount === e.amountPesewas) { n.same++; continue }
      if (was) await tx.update(ruleEntry).set({ endedAt: new Date(), endedBy: by.userId }).where(eq(ruleEntry.id, was.id))
      await tx.insert(ruleEntry).values({ organizationId: org, ...e, how: by.how, enteredBy: by.userId })
      if (was) n.corrected++
      else n.added++
    }
    return n
  })
  if (out.added || out.corrected) await trace({ action: 'rules.entries_saved', category: 'settings', level: 'platform', userId: by.userId, facts: { items: out.added + out.corrected } })
  return out
}

/** Takes an entry off (the wrong day, the wrong channel): it is missing again, not 0 */
export async function endEntry(id: string, userId: string) {
  const rows = await getAdminDB().update(ruleEntry).set({ endedAt: new Date(), endedBy: userId }).where(and(eq(ruleEntry.id, id), isNull(ruleEntry.endedAt))).returning({ id: ruleEntry.id })
  if (!rows.length) throw createError({ statusCode: 409, statusMessage: 'That one was corrected or taken off already. Open the page again to see it.' })
  await trace({ action: 'rules.entry_removed', category: 'settings', level: 'platform', userId, subject: { type: 'rule_entry', id } })
  return { ok: true }
}

/** What the rules still wait for: the whole months, the balances and the days of ad spend nobody has entered */
export async function missingEntries(today = accraToday()) {
  const yesterday = addDays(today, -1)
  const [entries, { cashDays }] = await Promise.all([liveEntries(today), rulesNow(RAISING_GROUP)])
  const last = wholeMonths(yesterday, 1)
  const first = entries.filter(e => e.kind === 'cost').map(e => e.day).sort()[0]
  // Asked for from the first month anyone entered; before that, only the month just over
  const months = first && first < last.from ? monthsIn({ from: first, to: last.to }) : [monthOf(last.from)]
  const cash = cashOn(entries, today, Number(cashDays))
  const channels = [...new Set(entries.filter(e => e.kind === 'spend').map(e => e.line))].sort()
  return {
    costs: costsByMonth(entries, months).missing,
    cash: cash.missing,
    cashDays: Number(cashDays),
    spend: channels.map(channel => ({ channel, days: spendGaps(entries, channel, lastDays(yesterday, 30)) })).filter(c => c.days.length)
  }
}

/** What the page shows: a year of months, the latest balances, 60 days of ad spend, what was corrected, and what is missing */
export async function entriesPage() {
  const org = await platform()
  const today = accraToday()
  const db = getAdminDB()
  const shown = { id: ruleEntry.id, kind: ruleEntry.kind, day: ruleEntry.day, line: ruleEntry.line, campaign: ruleEntry.campaign, amountPesewas: ruleEntry.amountPesewas, how: ruleEntry.how, enteredAt: ruleEntry.enteredAt, endedAt: ruleEntry.endedAt, by: userTable.name }
  const live = (kind: EntryKind, from: string) => db.select(shown).from(ruleEntry).leftJoin(userTable, eq(userTable.id, ruleEntry.enteredBy))
    .where(and(eq(ruleEntry.organizationId, org), eq(ruleEntry.kind, kind), isNull(ruleEntry.endedAt), gte(ruleEntry.day, from))).orderBy(desc(ruleEntry.day), ruleEntry.line, ruleEntry.campaign)
  const year = wholeMonths(addDays(today, -1), 12).from
  const [costs, cash, spend, ended, sources, missing] = await Promise.all([
    live('cost', year), live('cash', addDays(today, -90)), live('spend', addDays(today, -60)),
    db.select(shown).from(ruleEntry).leftJoin(userTable, eq(userTable.id, ruleEntry.enteredBy)).where(and(eq(ruleEntry.organizationId, org), isNotNull(ruleEntry.endedAt))).orderBy(desc(ruleEntry.endedAt)).limit(20),
    // The channels bookings came by, so spend is entered under the name its links have
    db.execute(sql`select source from (select source from booking where source is not null group by 1 union select line from rule_entry where kind = 'spend' and ended_at is null) x group by 1 order by 1 limit 40`),
    missingEntries(today)
  ])
  const row = (r: typeof costs[number]) => ({ ...r, kind: r.kind as EntryKind, by: r.by ?? 'Someone who has left', enteredAt: r.enteredAt.toISOString(), endedAt: r.endedAt?.toISOString() ?? null })
  return { today, costs: costs.map(row), cash: cash.map(row), spend: spend.map(row), ended: ended.map(row), channels: (sources.rows as Array<{ source: string }>).map(x => x.source), missing }
}
