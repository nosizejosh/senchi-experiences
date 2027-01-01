import { and, eq, sql } from 'drizzle-orm'
import { file, organization, partnerProfile, partnership, product } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { PARTNER_ANSWER_RULES, PARTNER_HOURS_MIN, partnerHoursMax } from '~~/layers/booking/shared/utils/partnerAnswerRules'
import { partnerHoursHistory } from '~~/layers/booking/server/utils/partnerHours'
import { REMINDER_RULES } from '~~/layers/booking/shared/utils/reminderRules'
import { copyNeeded, PAPER_COPY_RULES } from '../../../../../shared/utils/paperCopyRules'
import { paperCopyHistory } from '../../../../utils/paperCopy'
import { PERCENT_RULES } from '../../../../../shared/utils/percentRules'

/** GET /api/host/:slug/partners/:id — one partnership: terms, partner profile, products (#28), licences and checks (#136) */
export default defineEventHandler(async (event) => {
  const { org, user, role, canEdit } = await requireHostAccess(event)
  const id = routeId(event)
  const db = getAdminDB()
  const [deal] = await db.select().from(partnership)
    .where(and(eq(partnership.id, id), eq(partnership.hostOrganizationId, org.id))).limit(1)
  if (!deal) throw createError({ statusCode: 404, statusMessage: 'Partner not found' })

  const [partner] = await db.select({ id: organization.id, name: organization.name, slug: organization.slug })
    .from(organization).where(eq(organization.id, deal.partnerOrganizationId)).limit(1)
  // Named fields only: Paystack's codes for the partner's account never reach the browser (#67, D290)
  const [profile] = await db.select({
    partnerType: partnerProfile.partnerType, whatsappContact: partnerProfile.whatsappContact, licenceExpiresOn: partnerProfile.licenceExpiresOn, insuranceExpiresOn: partnerProfile.insuranceExpiresOn,
    status: partnerProfile.status, payoutSet: sql<boolean>`${partnerProfile.payoutRecipientRef} is not null`, payoutHint: partnerProfile.payoutHint
  }).from(partnerProfile).where(eq(partnerProfile.organizationId, deal.partnerOrganizationId)).limit(1)
  const products = await db.select({ id: product.id, name: product.name, slug: product.slug, status: product.status, netRatePesewas: product.netRatePesewas, guestPricePesewas: product.guestPricePesewas, rateIsEstimate: product.rateIsEstimate, requiredChecks: product.requiredChecks })
    .from(product).where(and(eq(product.organizationId, org.id), eq(product.partnershipId, deal.id))).orderBy(product.name)
  const [copy] = deal.agreementFileId ? await db.select({ id: file.id, name: file.originalName }).from(file).where(eq(file.id, deal.agreementFileId)).limit(1) : []
  const copyRules = await rulesNow(PAPER_COPY_RULES)
  const sysAdmin = isSystemAdmin((user as { role?: string | null }).role)
  const warn = await rulesNow(REMINDER_RULES)
  const window = await rulesNow(PARTNER_ANSWER_RULES, org.id)

  return {
    canEdit,
    partner,
    agreement: {
      rateBasis: deal.rateBasis,
      commissionPercent: deal.commissionPercent,
      ratesFixedUntil: deal.ratesFixedUntil,
      cancellationScale: deal.cancellationScale,
      guestDataDays: deal.guestDataDays,
      ratesAreEstimates: deal.ratesAreEstimates,
      status: deal.status,
      signedOn: deal.signedOn
    },
    /** The paper agreement's photo or scan, and whether one is needed (#1436). It has names and signatures on it, so only whoever may open Files sees what it is called */
    paper: {
      copy: canEdit ? copy ?? null : null, needed: copyNeeded(deal.paperCopy, profile?.partnerType ?? null, copyRules),
      /** Which answer it goes by, and what was said before: for sys-admins alone */
      exception: sysAdmin ? { own: deal.paperCopy, byKind: copyNeeded(null, profile?.partnerType ?? null, copyRules), history: await paperCopyHistory(deal.id) } : null
    },
    // How long this partner has to answer an ask (#677, D280): its own hours, or the host's while it has none
    answer: {
      own: deal.answerHours, host: window.answerHours, min: PARTNER_HOURS_MIN, max: partnerHoursMax(window),
      openHour: window.openHour, closeHour: window.closeHour, nextMorningHour: window.nextMorningHour,
      canEdit: sysAdmin || role === 'owner', history: await partnerHoursHistory(deal.id)
    },
    /** How far a commission and what a partner keeps can go (#1084) */
    percents: await rulesNow(PERCENT_RULES),
    profile: profile ?? null,
    products,
    // Licences and checks this host keeps for the partner (#136, D166), archived ones too
    checks: (await partnerCheckList(org.id, deal.partnerOrganizationId)).map(c => ({ ...c, status: c.archivedAt ? 'archived' : checkStatus(c.expiresOn, ghanaToday(), warn.checkWarnDays) })),
    checkKinds: CHECK_KIND_KEYS.map(k => ({ kind: k, label: CHECK_KINDS[k].label, needsFile: CHECK_KINDS[k].needsFile, line: CHECK_KINDS[k].line }))
  }
})
