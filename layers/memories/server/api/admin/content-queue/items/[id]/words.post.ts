import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { requireFileAdmin } from '../../../../../../../files/server/utils/orgFiles'
import { z } from '../../../../../../../shared/app/utils/zod'
import { changeContentWords, contentFail } from '../../../../../utils/contentQueue'

const body = z.object({ seal: z.string().max(200), words: z.record(z.string(), z.string().max(4000)) })

/** POST /api/admin/content-queue/items/:id/words — { seal, words }: a person's change to words that wait for a yes, held to the same rules (#1101). Sys-admins with two-step sign-in */
export default defineEventHandler(async (event) => {
  const me = await requireFileAdmin(event, { twoStep: true })
  const id = routeId(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Send every part, none of them empty.' })
  try { return await changeContentWords(id, b.data.seal, b.data.words, me.id) }
  catch (err) { contentFail(err) }
})
