import { and, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { organization, ruleEntry, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '../../../activity/server/utils/trace'
import { addDays } from '../../../catalogue/shared/utils/stayDates'
import { cashOn, CASH_ACCOUNTS, channelsIn, COST_LINES, costsByMonth, entryProblem, monthsIn, spendGaps, type Entry, type EntryKind, type EntryRow } from '../../shared/measures/entries'
import { lastDays, LOOKS_BACK, monthOf, wholeMonths } from '../../shared/measures/sums'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { RAISING_GROUP } from '../../shared/utils/rulebook'
import { accraToday, workOutYesterday } from '../measures/series'
import { withMetaSpend } from '../utils/channelCostSpend'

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

/** Every entry that counts, up to a day, and what Meta said of the days of ads nobody entered (#1097) */
export async function liveEntries(upTo: string): Promise<Entry[]> {
  const rows = await getAdminDB().select({ kind: ruleEntry.kind, day: ruleEntry.day, line: ruleEntry.line, campaign: ruleEntry.campaign, amountPesewas: ruleEntry.amountPesewas })
    .from(ruleEntry).innerJoin(organization, eq(organization.id, ruleEntry.organizationId)).where(and(eq(organization.isPlatform, true), isNull(ruleEntry.endedAt), sql`${ruleEntry.day} <= ${upTo}::date`))
  return withMetaSpend(rows.map(r => ({ ...r, kind: r.kind as EntryKind })), upTo)
}

type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]
/** One change at a time, so two people entering or taking off the same thing can't cross */
const inTurn = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock(hashtext('rule_entry'))`)
/** An entry to save; `basedOn` is the one the page showed there (null: none), so an older page can't undo what someone else put right */
export type ToSave = Entry & { basedOn?: string | null }

/** Keeps entries, all or none. One already there with the same amount is left; with another it is ended and the new one takes its place */
export async function saveEntries(entries: ToSave[], by: { userId: string, how: 'typed' | 'csv' }): Promise<{ added: number, corrected: number, same: number }> {
  const today = accraToday()
  for (const e of entries) {
    const why = entryProblem(e, today)
    if (why) throw createError({ statusCode: 422, statusMessage: why })
  }
  const org = await platform()
  const out = await getAdminDB().transaction(async (tx) => {
    await inTurn(tx)
    const n = { added: 0, corrected: 0, same: 0 }
    for (const { basedOn, ...e } of entries) {
      const [was] = await tx.select({ id: ruleEntry.id, amount: ruleEntry.amountPesewas }).from(ruleEntry)
        .where(and(eq(ruleEntry.organizationId, org), eq(ruleEntry.kind, e.kind), eq(ruleEntry.day, e.day), eq(ruleEntry.line, e.line), eq(ruleEntry.campaign, e.campaign), isNull(ruleEntry.endedAt))).limit(1)
      if (was?.amount === e.amountPesewas) { n.same++; continue }
      if (basedOn !== undefined && basedOn !== (was?.id ?? null)) throw createError({ statusCode: 409, statusMessage: `Someone changed ${nameOf(e)} since you opened this. Nothing was saved: refresh to see theirs.` })
      if (was) await tx.update(ruleEntry).set({ endedAt: new Date(), endedBy: by.userId }).where(eq(ruleEntry.id, was.id))
      await tx.insert(ruleEntry).values({ organizationId: org, ...e, how: by.how, enteredBy: by.userId })
      if (was) n.corrected++
      else n.added++
    }
    return n
  })
  // A logged campaign's days over are looked at each hour, so they can't wait for the night (#1097)
  if ((out.added || out.corrected) && entries.some(e => e.kind === 'spend')) await workOutYesterday('cost_to_win')
  if (out.added || out.corrected) await trace({ action: 'rules.entries_saved', category: 'settings', level: 'platform', userId: by.userId, facts: { items: out.added + out.corrected } })
  return out
}

const nameOf = (e: Entry) => (COST_LINES as Record<string, string>)[e.line] ?? (CASH_ACCOUNTS as Record<string, string>)[e.line] ?? e.line

/** Takes an entry off (the wrong day, the wrong channel): it is missing again, not 0 */
export async function endEntry(id: string, userId: string) {
  const rows = await getAdminDB().transaction(async (tx) => {
    await inTurn(tx)
    return tx.update(ruleEntry).set({ endedAt: new Date(), endedBy: userId }).where(and(eq(ruleEntry.id, id), isNull(ruleEntry.endedAt))).returning({ id: ruleEntry.id, kind: ruleEntry.kind })
  })
  if (!rows.length) throw createError({ statusCode: 409, statusMessage: 'That one was corrected or taken off already. Open the page again to see it.' })
  if (rows[0]!.kind === 'spend') await workOutYesterday('cost_to_win')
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
  return {
    costs: costsByMonth(entries, months).missing,
    cash: cash.missing,
    /** The day the other account was entered, when only one was */
    cashBeside: cash.beside,
    cashDays: Number(cashDays),
    spend: channelsIn(entries).flatMap(channel => spendGaps(entries, channel, lastDays(yesterday, LOOKS_BACK.won)).map(g => ({ channel, ...g }))),
    /** No ads were ever entered: the rules take it that none run, so the page says so */
    noAds: !entries.some(e => e.kind === 'spend')
  }
}

/** The newest balances and days of ad spend the page lists before it is asked for all of them */
const LISTED = 100
/** What the page shows: every month's costs, the latest balances and ad spend (or `all`), what was corrected or taken off and by whom, and what is missing */
export async function entriesPage(all: boolean) {
  const org = await platform()
  const today = accraToday()
  const db = getAdminDB()
  const ender = alias(userTable, 'ender')
  const shown = { id: ruleEntry.id, kind: ruleEntry.kind, day: ruleEntry.day, line: ruleEntry.line, campaign: ruleEntry.campaign, amountPesewas: ruleEntry.amountPesewas, how: ruleEntry.how, enteredAt: ruleEntry.enteredAt, endedAt: ruleEntry.endedAt, by: userTable.name, endedBy: ender.name }
  const rows = () => db.select(shown).from(ruleEntry).leftJoin(userTable, eq(userTable.id, ruleEntry.enteredBy)).leftJoin(ender, eq(ender.id, ruleEntry.endedBy)).$dynamic()
  const live = (kind: EntryKind, most?: number) => {
    const q = rows().where(and(eq(ruleEntry.organizationId, org), eq(ruleEntry.kind, kind), isNull(ruleEntry.endedAt))).orderBy(desc(ruleEntry.day), ruleEntry.line, ruleEntry.campaign)
    return most ? q.limit(most) : q
  }
  const most = all ? undefined : LISTED + 1
  const [costs, cash, spend, ended, sources, missing] = await Promise.all([
    // Every month, however old: one entered under the wrong year is asked for until it is taken off
    live('cost'), live('cash', most), live('spend', most),
    rows().where(and(eq(ruleEntry.organizationId, org), isNotNull(ruleEntry.endedAt))).orderBy(desc(ruleEntry.endedAt)).limit(20),
    // The channels bookings came by, so spend is entered under the name its links have
    db.execute(sql`select source from (select source from booking where source is not null group by 1 union select line from rule_entry where kind = 'spend' and ended_at is null) x group by 1 order by 1 limit 40`),
    missingEntries(today)
  ])
  const gone = 'Someone who has left'
  const row = (r: typeof costs[number]): EntryRow => ({ ...r, kind: r.kind as EntryKind, by: r.by ?? gone, enteredAt: r.enteredAt.toISOString(), endedAt: r.endedAt?.toISOString() ?? null, endedBy: r.endedAt ? r.endedBy ?? gone : null })
  const listed = (x: typeof costs) => (all ? x : x.slice(0, LISTED)).map(row)
  return {
    today, costs: costs.map(row), cash: listed(cash), spend: listed(spend), more: !all && (cash.length > LISTED || spend.length > LISTED), ended: ended.map(row),
    channels: (sources.rows as Array<{ source: string }>).map(x => x.source), missing
  }
}
