import { logAuditEvent } from '~~/server/utils/auditLogger'
import { getAuthSession } from '~~/server/utils/auth'
import { isApplying } from '~~/server/utils/orgApplications'
import { checkOrgRole } from '~~/server/utils/orgHelpers'
import { allowRequest } from '~~/server/utils/rateLimit'
import { ORG_LOGO_MAX_BYTES, ORG_LOGO_WORDS } from '../../../shared/utils/orgLogo'
import { drawOrgLogo, setOrgLogo } from '../../utils/orgLogo'

/**
 * POST /api/org/logo — the active organisation's logo (#751). Its owner, as
 * for its name (401, 403); multipart, one JPEG, PNG, GIF or WebP told by its
 * bytes (415), up to 1 MB (413), 10 a minute. Refused while 82Brands hasn't
 * approved the business (403): the address it is served at is public, and
 * until then anyone may sign up and call itself anything (#68).
 */
export default defineEventHandler(async (event) => {
  const { orgId } = await checkOrgRole(event, ['owner'])
  setHeader(event, 'cache-control', 'private, no-store')
  if (await isApplying(orgId)) throw createError({ statusCode: 403, statusMessage: ORG_LOGO_WORDS.applying })
  if (!allowRequest(`org-logo:${orgId}`, 10, 60_000)) throw createError({ statusCode: 429, statusMessage: ORG_LOGO_WORDS.often })
  // As for staff photos: a body that doesn't say its size, or says a big one, is refused before it is read
  if (!getHeader(event, 'content-length')) throw createError({ statusCode: 411, statusMessage: ORG_LOGO_WORDS.size })
  if (Number(getHeader(event, 'content-length')) > ORG_LOGO_MAX_BYTES + 64 * 1024) throw createError({ statusCode: 413, statusMessage: ORG_LOGO_WORDS.size })
  const files = ((await readMultipartFormData(event)) ?? []).filter(p => p.filename && p.data?.length)
  if (files.length !== 1) throw createError({ statusCode: 400, statusMessage: ORG_LOGO_WORDS.none })
  if (files[0]!.data.length > ORG_LOGO_MAX_BYTES) throw createError({ statusCode: 413, statusMessage: ORG_LOGO_WORDS.size })
  const logo = await setOrgLogo(orgId, await drawOrgLogo(files[0]!.data))
  const session = await getAuthSession(event)
  await logAuditEvent({ userId: session?.user?.id, category: 'organization', action: 'org.logo_set', targetType: 'organization', targetId: orgId, status: 'success' })
  return { logo }
})
