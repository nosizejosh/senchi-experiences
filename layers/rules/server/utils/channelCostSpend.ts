import { and, eq, sql } from 'drizzle-orm'
import { adCampaign, adSpend, organization } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import type { Entry } from '../../shared/measures/entries'

const key = (e: Entry) => `${e.kind} ${e.day} ${e.line} ${e.campaign}`

/**
 * What a person entered, and beside it what Meta said a logged campaign's day
 * cost, where nobody entered that day (#1097, D502). So every rule that counts
 * ads (R2, R3, R8, R30) counts Meta's with no change of its own, and what a
 * person typed always stands. What was read stays counted after Channel cost is
 * switched off: the money was spent.
 *
 * An ad set logged again is the newer campaign's from its first day, or a day
 * read for both would count twice. Under another name the older one's days are
 * 0 from then on, which is what says that it stopped.
 *
 * Kept apart from `channelCost.ts`, which reads the entries itself.
 */
export async function withMetaSpend(entered: Entry[], upTo: string): Promise<Entry[]> {
  const rows = await getAdminDB().select({
    day: adSpend.day, line: adCampaign.channel, campaign: adCampaign.campaign, amountPesewas: adSpend.amountPesewas,
    newer: sql<string | null>`(select n.channel || ' ' || n.campaign from ad_campaign n where n.id <> ${adCampaign.id} and n.ad_set_id = ${adCampaign.adSetId} and n.started_on > ${adCampaign.startedOn} and n.started_on <= ${adSpend.day} order by n.started_on desc limit 1)`
  }).from(adSpend).innerJoin(adCampaign, eq(adCampaign.id, adSpend.campaignId)).innerJoin(organization, eq(organization.id, adSpend.organizationId))
    .where(and(eq(organization.isPlatform, true), sql`${adSpend.day} <= ${upTo}::date`))
  const typed = new Set(entered.map(key))
  return [...entered, ...rows.filter(r => r.newer !== `${r.line} ${r.campaign}`).map(({ newer, ...r }): Entry => ({ kind: 'spend', ...r, amountPesewas: newer ? 0 : r.amountPesewas })).filter(e => !typed.has(key(e)))]
}
