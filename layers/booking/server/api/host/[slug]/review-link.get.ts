import { rulesNow } from '~~/server/utils/ruleSettings'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { requireHostAccess } from '../../../../../catalogue/server/utils/hostCatalogue'
import { REVIEW_REPLY_RULES } from '../../../../shared/utils/reviewReply'
import { hostLink } from '../../../utils/reviewReplyLink'

/** GET /api/host/:slug/review-link — the host's Google review link, whether it is offered now, and who may change it (#1098, D492). The host's members and sys-admins */
export default defineEventHandler(async (event) => {
  const { org, user, role } = await requireHostAccess(event)
  setHeader(event, 'cache-control', 'private, no-store')
  const [link, rules] = await Promise.all([hostLink(org.id), rulesNow(REVIEW_REPLY_RULES)])
  return { ...link, offered: rules.google === 'on', from: rules.googleFrom, canEdit: isSystemAdmin((user as { role?: string | null }).role) || role === 'owner' }
})
