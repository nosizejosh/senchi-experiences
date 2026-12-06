import { requireLabAdmin } from '../../../utils/requireLabAdmin'
import { labPaySettings } from '../../../utils/labData'
import { DEFAULT_LAB_PAY } from '../../../../shared/utils/labPay'

/** GET /api/admin/lab/settings — sys-admins only (#282): the pay rates in force and the defaults */
export default defineEventHandler(async (event) => {
  await requireLabAdmin(event)
  return { pay: await labPaySettings(), defaults: DEFAULT_LAB_PAY }
})
