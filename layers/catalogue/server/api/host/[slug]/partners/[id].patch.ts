import { z } from 'zod'
import { PARTNER_TYPES } from '../../../../../shared/utils/partnerTypes'
import { and, eq } from 'drizzle-orm'
import { file, organization, partnerProfile, partnership, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '~~/layers/activity/server/utils/trace'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { whatsappOn } from '~~/server/utils/whatsapp'
import { signedOnSale } from '../../../../../../field/server/utils/agreementGate'
import { requireTwoStep } from '../../../../../../booking/server/utils/twoStep'
import { copyNeeded, PAPER_COPY_RULES } from '../../../../../shared/utils/paperCopyRules'
import { PERCENT_RULES, percentProblem, scaleProblem } from '../../../../../shared/utils/percentRules'

/**
 * PATCH /api/host/:slug/partners/:id — the agreement terms and the
 * partner's operating details (#28). In Phase 0 partners don't sign in, so
 * the host keeps their profile. Where a partner is paid is never changed
 * here: only `savePayoutAccount()` does, with two-step sign-in (#67, D290).
 * The day a paper agreement was signed needs two-step sign-in too, and is never
 * one still to come: it lets the partner's products on sale (#1381, D538). So
 * does the photo or scan of it, which 82Brands may ask for (#1436).
 */
// Whole percents inside System → Bookings' bounds: `percentProblem()` says so in words (#1084)
const tier = z.object({ minDaysBefore: z.number().int().min(0).max(365), partnerKeepsPercent: z.number().min(0).max(100) })
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable()
const body = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  agreement: z.object({
    rateBasis: z.enum(['net_rate', 'commission']).optional(),
    commissionPercent: z.number().min(0).max(100).nullable().optional(),
    ratesFixedUntil: date.optional(),
    cancellationScale: z.array(tier).min(1).max(6).optional(),
    guestDataDays: z.number().int().min(1).max(365).optional(),
    ratesAreEstimates: z.boolean().optional(),
    status: z.enum(['active', 'paused', 'ended']).optional(),
    signedOn: date.optional(),
    /** The photo or scan of the paper one, from this host's own Files */
    agreementFileId: z.string().uuid().nullable().optional()
  }).optional(),
  profile: z.object({
    partnerType: z.enum(PARTNER_TYPES).optional(),
    whatsappContact: z.string().trim().max(30).nullable().optional(),
    licenceExpiresOn: date.optional(),
    insuranceExpiresOn: date.optional(),
    status: z.enum(['onboarding', 'active', 'paused', 'ended']).optional()
  }).optional()
})

/** 2027-02-31 looks like one and isn't */
const isRealDay = (d: string) => { const t = new Date(`${d}T00:00:00Z`); return !Number.isNaN(t.getTime()) && t.toISOString().startsWith(d) }

export default defineEventHandler(async (event) => {
  const { org, user } = await requireHostAccess(event, { write: true })
  const id = routeId(event)
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Check the form' })
  const input = parsed.data
  const db = getAdminDB()

  const [deal] = await db.select().from(partnership)
    .where(and(eq(partnership.id, id), eq(partnership.hostOrganizationId, org.id))).limit(1)
  if (!deal) throw createError({ statusCode: 404, statusMessage: 'Partner not found' })

  const percents = await rulesNow(PERCENT_RULES)
  // Left empty, a commission is none at all; one agreed that way before stays
  const next = { basis: input.agreement?.rateBasis ?? deal.rateBasis, commission: input.agreement?.commissionPercent === undefined ? deal.commissionPercent : input.agreement.commissionPercent }
  const wasEmpty = deal.rateBasis === 'commission' && deal.commissionPercent == null
  const wrong = percentProblem('commission', next.basis === 'commission' && next.commission == null && !wasEmpty ? 0 : input.agreement?.commissionPercent, percents, [deal.commissionPercent])
    ?? scaleProblem(input.agreement?.cancellationScale, percents, deal.cancellationScale)
  if (wrong) throw createError({ statusCode: 422, statusMessage: wrong })
  if (input.agreement?.cancellationScale) {
    const s = input.agreement.cancellationScale
    const sorted = [...s].sort((a, b) => b.minDaysBefore - a.minDaysBefore)
    if (sorted.at(-1)!.minDaysBefore !== 0) throw createError({ statusCode: 400, statusMessage: 'The scale needs a step from 0 days' })
    if (new Set(s.map(t => t.minDaysBefore)).size !== s.length) throw createError({ statusCode: 400, statusMessage: 'Each step needs its own number of days' })
    input.agreement.cancellationScale = sorted
  }
  if (input.profile?.whatsappContact) {
    const phone = normalisePhone(input.profile.whatsappContact)
    if (!phone) throw createError({ statusCode: 400, statusMessage: 'That WhatsApp number does not look right' })
    input.profile.whatsappContact = phone
  }

  // While WhatsApp is on, a tap from this number can cancel and refund a booking (#507, D301): changing it asks for
  // what every refund does (D61, D84)
  if (input.profile?.whatsappContact !== undefined && whatsappOn()) {
    const [now] = await db.select({ phone: partnerProfile.whatsappContact }).from(partnerProfile).where(eq(partnerProfile.organizationId, deal.partnerOrganizationId)).limit(1)
    const [me] = await db.select({ on: userTable.twoFactorEnabled }).from(userTable).where(eq(userTable.id, user.id)).limit(1)
    if ((now?.phone ?? null) !== input.profile.whatsappContact && !me?.on) throw createError({ statusCode: 403, statusMessage: 'Two-step sign-in required to change this number', message: 'Turn on two-step sign-in in Settings → Security first: a tap from this number can refund a guest' })
  }

  // What they signed on a phone says a price, and what is on sale pays it (#1381, D538)
  if (next.basis !== deal.rateBasis) {
    const held = await signedOnSale(deal.id)
    if (held.length) throw createError({ statusCode: 422, statusMessage: `They signed the price we pay for what is on sale: ${held.slice(0, 3).join(', ')}${held.length > 3 ? ` and ${held.length - 3} more` : ''}. Take it off sale before you change how we pay` })
  }

  // Their products go on sale by this day while agreements are signed on a phone (D506), so it is written down as money is
  const signedOn = input.agreement?.signedOn
  const newDay = signedOn !== undefined && signedOn !== deal.signedOn
  if (newDay) {
    if (signedOn && !isRealDay(signedOn)) throw createError({ statusCode: 400, statusMessage: 'Signed on: that isn\'t a day' })
    if (signedOn && signedOn > ghanaToday()) throw createError({ statusCode: 422, statusMessage: 'Signed on: a day still to come can\'t be when it was signed' })
    await requireTwoStep(user.id, 'change the day a paper agreement was signed')
  }
  const fileId = input.agreement?.agreementFileId
  const newFile = fileId !== undefined && fileId !== deal.agreementFileId
  if (newFile) {
    await requireTwoStep(user.id, 'change the copy of a paper agreement')
  }
  const copyRules = await rulesNow(PAPER_COPY_RULES)
  const kind = input.profile?.partnerType
  let newKind: { before: string | null } | null = null

  await db.transaction(async (tx) => {
    const [now] = await tx.select({ day: partnership.signedOn, copy: partnership.agreementFileId, own: partnership.paperCopy }).from(partnership).where(eq(partnership.id, deal.id)).for('update').limit(1)
    const [is] = await tx.select({ kind: partnerProfile.partnerType }).from(partnerProfile).where(eq(partnerProfile.organizationId, deal.partnerOrganizationId)).for('update').limit(1)
    const was = is?.kind ?? null
    if (kind !== undefined && kind !== was) {
      newKind = { before: was }
      // Who needs a copy is 82Brands' to say, and it goes by the kind: a host can't step out of it (#1436)
      if (!isSystemAdmin((user as { role?: string | null }).role) && copyNeeded(null, was, copyRules) && !copyNeeded(null, kind, copyRules)) throw createError({ statusCode: 403, statusMessage: 'Type: 82Brands asks for a copy of the agreement from this kind of partner, so only 82Brands can change it to one it doesn\'t ask' })
    }
    // Locked, so nobody archives it in Files at that moment
    if (newFile && fileId && !(await tx.select({ id: file.id }).from(file).where(and(eq(file.id, fileId), eq(file.organizationId, org.id), eq(file.isActive, true))).for('update').limit(1)).length) throw createError({ statusCode: 400, statusMessage: 'That copy isn\'t in your Files' })
    // Only when the day or its copy changes: a day written down before a copy was asked for never stops another save
    if (newDay || newFile) {
      const [day, copy] = [signedOn === undefined ? now!.day : signedOn, fileId === undefined ? now!.copy : fileId]
      if (day && !copy && copyNeeded(now!.own, kind ?? was, copyRules)) throw createError({ statusCode: 422, statusMessage: 'Signed on: this partner\'s paper agreement needs a photo or scan. Add it with the day' })
    }
    if (input.name) await tx.update(organization).set({ name: input.name }).where(eq(organization.id, deal.partnerOrganizationId))
    if (input.agreement && Object.keys(input.agreement).length) await tx.update(partnership).set(input.agreement).where(eq(partnership.id, deal.id))
    if (input.profile && Object.keys(input.profile).length) {
      await tx.insert(partnerProfile).values({ organizationId: deal.partnerOrganizationId, partnerType: input.profile.partnerType ?? 'other', ...input.profile })
        .onConflictDoUpdate({ target: partnerProfile.organizationId, set: input.profile })
    }
  })

  await trace({
    action: 'partner.update',
    userId: user.id,
    subject: { type: 'partnership', id: deal.id },
    change: [...(input.name ? ['name'] : []), ...Object.keys(input.agreement ?? {}), ...Object.keys(input.profile ?? {}).filter(f => f !== 'partnerType' || newKind)]
      // Which day, and the one before it: the rest says only that it changed
      .map(field => field === 'signedOn' && newDay ? { field, before: deal.signedOn, after: signedOn } : field === 'agreementFileId' && newFile ? { field, before: deal.agreementFileId, after: fileId } : field === 'partnerType' && newKind ? { field, before: newKind.before, after: kind } : { field })
  })
  // Guests see the change on their next page load (#177)
  await clearPublicCaches()
  return { ok: true }
})
