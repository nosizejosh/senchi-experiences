import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { z } from '../../../../../shared/app/utils/zod'
import { GROUP_CODE } from '../../../../../groups/shared/utils/groupPlan'
import { loadGroup, memberOf } from '../../../../../groups/server/utils/groupData'
import { huntAct, huntView } from '../../../utils/huntData'
import { huntOf } from '../../../utils/huntPeople'

const ID = z.string().uuid()
const body = z.discriminatedUnion('do', [
  z.object({ do: z.literal('team'), team: ID }).strict(),
  z.object({ do: z.literal('ready'), yes: z.number().int().min(0).max(20) }).strict(),
  z.object({ do: z.literal('name'), name: z.string().max(80) }).strict(),
  z.object({ do: z.literal('move'), member: ID, team: ID }).strict(),
  z.object({ do: z.literal('word'), word: z.string().max(60) }).strict()
])

/**
 * POST /api/hunts/:code/act — what a member does in their plan's hunt, by the
 * token in `x-group-member`: join a team, say yes to the safety lines, name
 * their team, type the word on a card; an organiser also puts someone in a
 * team. Finds are timed here, never by the phone, and a team's next one
 * waits. Answers { ok, view, found? }. 60 a minute per member.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`hunt-act-ip:${clientIp(event)}`, 240, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  const code = String(getRouterParam(event, 'code') ?? '')
  setHeader(event, 'cache-control', 'no-store')
  const none = () => createError({ statusCode: 404, statusMessage: 'There is no hunt here.' })
  if (!GROUP_CODE.test(code)) throw none()
  const g = await loadGroup(code)
  const me = await memberOf(event, g.id)
  if (!me) throw createError({ statusCode: 401, statusMessage: 'Join the plan first.' })
  if (!allowRequest(`hunt-act:${me.id}`, 60, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Slow down a little and try again.' })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'I didn\'t understand that.' })
  const h = await huntOf(g.id)
  if (!h) throw none()
  const done = await huntAct(h, me, parsed.data)
  return { ...done, view: await huntView((await huntOf(g.id))!, me) }
})
