import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { leadFields } from '../../../utils/leadBody'
import { addLead, pipelineFail } from '../../../utils/leads'

const body = leadFields.partial().required({ kind: true, name: true })

/** POST /api/admin/pipeline — adds a lead (#1095, D439): { kind, name, … }. Without an owner it is the caller's. 409 when that kind already has the name; 422 with the problem in words. Sys-admins */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give at least what it is and its name.' })
  const { ownerId, ...l } = parsed.data
  try {
    return await addLead({ contactName: null, contactRole: null, stage: 'found', valuePesewas: null, source: null, nextStep: null, nextOn: null, notes: null, ...l }, ownerId, me.id)
  }
  catch (err) {
    pipelineFail(err)
  }
})
