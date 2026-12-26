import { and, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm'
import { groupMember, hunt, huntFind, huntPlayer, huntTeam } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { huntState, type HuntState } from '../../shared/utils/hunt'

/**
 * What a shared plan needs of its hunt (#934, D386): the way in from its
 * page, and what happens to the players when someone leaves or a plan is
 * forgotten. Apart from huntData.ts, which needs the plan's own helpers, so
 * that neither file imports the other in a circle.
 */
type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
export type HuntRow = typeof hunt.$inferSelect
export const stateOf = (h: Pick<HuntRow, 'startsAt' | 'endsAt' | 'stoppedAt'>, now = Date.now()) => huntState({ startsAt: h.startsAt, endsAt: h.endsAt, stopped: !!h.stoppedAt }, now)

/** The plan's hunt: the one that stands, else the last one it had (how it ended, or why it was called off) */
export async function huntOf(groupId: string): Promise<HuntRow | null> {
  const [h] = await getAdminDB().select().from(hunt).where(eq(hunt.groupId, groupId)).orderBy(sql`(${hunt.stoppedAt} is not null or ${hunt.endsAt} <= now())`, desc(hunt.createdAt)).limit(1)
  return h ?? null
}

/** The hunt on a member's plan page: enough for the way in */
export async function huntOnPlan(groupId: string): Promise<{ title: string, startsAt: string, endsAt: string, state: HuntState } | null> {
  const h = await huntOf(groupId)
  return h ? { title: h.title, startsAt: h.startsAt.toISOString(), endsAt: h.endsAt.toISOString(), state: stateOf(h) } : null
}
/** Someone joined the plan: an open lobby shows them under "In no team yet" */
export const huntJoined = (tx: Pick<Tx, 'update'>, groupId: string) => tx.update(hunt).set({ version: sql`${hunt.version} + 1` }).where(eq(hunt.groupId, groupId))
/**
 * Members who leave or are forgotten: out of their team, their yes gone, and
 * their finds the team's. Call it before `group_member` is touched: it takes
 * the hunts' rows first, as every act in a hunt does, so the two can't wait
 * for each other.
 */
export async function dropHuntPlayers(tx: Pick<Tx, 'delete' | 'update' | 'select'>, memberIds: string[]) {
  if (!memberIds.length) return
  const theirs = (await tx.select({ id: hunt.id }).from(hunt).where(inArray(hunt.groupId, tx.select({ id: groupMember.groupId }).from(groupMember).where(inArray(groupMember.id, memberIds)))).orderBy(hunt.id).for('update')).map(h => h.id)
  if (!theirs.length) return
  await tx.delete(huntPlayer).where(inArray(huntPlayer.memberId, memberIds))
  await tx.update(huntFind).set({ memberId: null }).where(and(inArray(huntFind.memberId, memberIds), isNotNull(huntFind.memberId)))
  await tx.update(hunt).set({ version: sql`${hunt.version} + 1` }).where(inArray(hunt.id, theirs))
}
/** A whole plan forgotten: its hunts keep their times and counts, and nobody's name, number or team's name */
export async function forgetHunts(tx: Pick<Tx, 'delete' | 'update' | 'select'>, groupId: string) {
  const ids = (await tx.select({ id: hunt.id }).from(hunt).where(eq(hunt.groupId, groupId))).map(h => h.id)
  if (!ids.length) return
  await tx.delete(huntPlayer).where(inArray(huntPlayer.huntId, ids))
  await tx.update(huntFind).set({ memberId: null }).where(inArray(huntFind.huntId, ids))
  await tx.update(huntTeam).set({ name: sql`'Team ' || (${huntTeam.idx} + 1)` }).where(inArray(huntTeam.huntId, ids))
  await tx.update(hunt).set({ marshals: [], crossingMarshal: null, keepAway: null, prize: null, stoppedReason: sql`case when ${hunt.stoppedAt} is null then null else 'Called off' end` }).where(inArray(hunt.id, ids))
}
/** For the guest's own copy (#515): their teams, their yes and what they found */
export async function huntsOfMembers(memberIds: string[]) {
  if (!memberIds.length) return []
  const db = getAdminDB()
  const rows = await db.select({ memberId: huntPlayer.memberId, hunt: hunt.title, on: hunt.startsAt, team: huntTeam.name, saidYesAt: huntPlayer.readyAt, toWording: huntPlayer.safetyVersion, found: sql<number>`(select count(*)::int from hunt_find f where f.member_id = ${huntPlayer.memberId} and f.hunt_id = ${hunt.id})` })
    .from(huntPlayer).innerJoin(hunt, eq(hunt.id, huntPlayer.huntId)).innerJoin(huntTeam, eq(huntTeam.id, huntPlayer.teamId)).where(inArray(huntPlayer.memberId, memberIds))
  return rows
}
