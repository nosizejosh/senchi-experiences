import { z } from 'zod'
import { requireMoneyAdmin } from '~~/layers/payments/server/utils/requireSysAdmin'

/** `plate`: the one they read the paper against */
const plate = z.string().max(20)
const body = z.union([z.strictObject({ ok: z.literal(true), expiresOn: z.string().max(10), plate }), z.strictObject({ ok: z.literal(false), note: z.string().trim().max(300), plate })])

/** POST /api/admin/vehicles/papers/:paperId — a car's paper is good until the day read from it, or goes back with why (#1118, D166). A sys-admin with two-step sign-in: it is what lets a car carry guests */
export default defineEventHandler(async (event) => {
  const user = await requireMoneyAdmin(event)
  const id = routeId(event, 'paperId')
  return await answerCarPaper(id, await readFleetBody(event, body, 'Say it is good and its last day, or what is wrong'), user.id)
})
