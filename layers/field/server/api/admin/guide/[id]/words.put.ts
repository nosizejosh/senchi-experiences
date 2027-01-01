import { requireMoneyAdmin, requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { guideWords } from '../../../../utils/guideBody'
import { guideIsLive, saveGuideWords } from '../../../../utils/guide'

/** PUT /api/admin/guide/:id/words — keeps the words for guests (#1128, D514). On a page that is on the guide they show at once, so it asks what publishing asks: two-step sign-in and a confirm (D88). Sys-admins */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const id = routeId(event)
  const input = guideWords.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Those words can\'t be read. Reload the page and try again.' })
  const live = await guideIsLive(id)
  if (live) {
    await requireMoneyAdmin(event)
    if (!input.data.confirm) throw createError({ statusCode: 400, statusMessage: 'It is on the guide, so this shows guests at once. Confirm that.' })
  }
  const { seal, confirm: _, ...words } = input.data
  return await saveGuideWords(me.id, id, words, { live, seal })
})
