import { z } from 'zod'
import { APPLICATION_LIMITS as MAX } from '../../../../layers/shared/shared/utils/orgApplication'
import { saveApplication } from '../../../utils/orgApplications'
import { requireOrgAccess } from '../../../utils/orgKinds'

const text = (max: number) => z.string().trim().max(max).nullable().transform(v => v || null)
const body = z.object({
  slug: z.string().min(1).max(80),
  kind: z.enum(['host', 'creator', 'rides']),
  businessType: z.enum(['person', 'registered']).nullable(),
  registrationNumber: text(MAX.registrationNumber),
  about: text(MAX.about),
  area: text(MAX.area),
  contactName: text(MAX.contactName),
  contactPhone: text(MAX.contactPhone),
  licence: z.enum(['have', 'applied', 'none']).nullable(),
  licenceFileId: z.uuid().nullable(),
  homeArea: text(MAX.area).default(null),
  reach: z.enum(['town', 'region', 'anywhere']).nullable().default(null)
})

/**
 * PUT /api/org/application — the business saves its application (#68, D291),
 * finished or not. Its own owners and admins, never a sys-admin for them, and
 * only while it is a draft or was sent back.
 */
export default defineEventHandler(async (event) => {
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Check the form and try again' })
  const { slug, ...fields } = parsed.data
  const { org, role } = await requireOrgAccess(event, slug)
  if (role !== 'owner' && role !== 'admin') throw createError({ statusCode: 403, statusMessage: 'Only this organisation\'s owners and admins can change its application' })
  return await saveApplication(org.id, fields)
})
