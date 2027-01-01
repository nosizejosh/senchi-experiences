import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { z } from '../../../../../shared/app/utils/zod'
import { huntAct, huntView } from '../../../utils/huntData'
import { huntReader } from '../../../utils/huntReader'

const ID = z.string().uuid()
const body = z.discriminatedUnion('do', [
  z.object({ do: z.literal('team'), team: ID }).strict(),
  z.object({ do: z.literal('ready'), yes: z.number().int().min(0).max(20) }).strict(),
  z.object({ do: z.literal('name'), name: z.string().max(80) }).strict(),
  z.object({ do: z.literal('move'), member: ID, team: ID }).strict(),
  z.object({ do: z.literal('word'), word: z.string().max(60) }).strict()
])

/**
 * POST /api/hunts/:code/act — what a member does in their plan's hunt, or a
 * ticket holder in theirs (#1336), by the
 * token in `x-group-member`: join a team, say yes to the safety lines, name
 * their team, type the word on a card; an organiser also puts someone in a
 * team. Finds are timed here, never by the phone, and a team's next one
 * waits. Answers { ok, view, found? }. 60 a minute per member.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`hunt-act-ip:${clientIp(event)}`, 240, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  const r = await huntReader(event)
  if (!r.me) throw createError({ statusCode: 401, statusMessage: 'Take your place from your booking\'s link first.' })
  const me = r.me
  if (!allowRequest(`hunt-act:${me.id}`, 60, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Slow down a little and try again.' })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'I didn\'t understand that.' })
  const done = await huntAct(r.hunt, me, parsed.data)
  const now = await huntReader(event)
  if (!now.me) throw createError({ statusCode: 401, statusMessage: 'This booking has no places now.' })
  return { ...done, view: await huntView(now.hunt, me) }
})
