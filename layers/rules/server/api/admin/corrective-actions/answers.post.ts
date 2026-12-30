import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { answerBody, readCorrective } from '../../../utils/correctiveActionBody'
import { correctiveFail, markWrongAnswer } from '../../../utils/correctiveActions'

/** POST /api/admin/corrective-actions/answers — an answer in a saved chat was wrong, and why: a record opens at once (#1126, D478). Sys-admins only */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  return markWrongAnswer(await readCorrective(event, answerBody), me.id).catch(correctiveFail)
})
