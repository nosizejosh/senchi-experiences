import { requireMoneyAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { ownersBody, readCorrective } from '../../../utils/correctiveActionBody'
import { correctiveFail, saveOwners } from '../../../utils/correctiveActions'

/** PUT /api/admin/corrective-actions/owners — gives kinds of records to other sys-admins (#1126): two-step sign-in, a reason and the version read, kept in its history */
export default defineEventHandler(async (event) => {
  const me = await requireMoneyAdmin(event)
  const { owners, reason, basedOn } = await readCorrective(event, ownersBody)
  return saveOwners(owners as Record<string, string>, { userId: me.id, reason, basedOn }).catch(correctiveFail)
})
