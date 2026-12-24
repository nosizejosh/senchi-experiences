import { and, asc, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { product } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { isIsoDate } from '../../../shared/utils/quote'
import { COMPANY_TOKEN } from '../../../../booking/shared/utils/companyLink'
import { linkPrices, resolveLink } from '../../../../booking/server/utils/companyLinks'

/**
 * POST /api/plan/company-prices — public, the company's booking link is the
 * key (#641, D285): what its rate card asks per unit on a day, by product
 * slug, so the planner's lists and the Keep or skip cards show the price the
 * total will use. Only published products of the link's host, the same record
 * the public pages show for a slug; never a draft, a net rate or the
 * company's details. The token comes in the body, never an address (D256).
 * 410 for an ended or unknown link, as the quote answers. The amounts are
 * for reading only: the quote and the booking work theirs out again.
 */
const body = z.object({ company: z.string().regex(COMPANY_TOKEN), date: z.string().refine(isIsoDate) })

export default defineEventHandler(async (event) => {
  if (!allowRequest(`company-prices:${clientIp(event)}`, 60, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give the company link and a date (YYYY-MM-DD).' })
  const company = await resolveLink(parsed.data.company)
  setHeader(event, 'cache-control', 'no-store')
  if (!company) throw createError({ statusCode: 410, statusMessage: 'This company booking link has ended. Ask your company for its new link.', data: { companyLink: 'ended' } })
  const card = await linkPrices(company, parsed.data.date)
  if (!card.size) return { prices: {} as Record<string, number> }

  const db = getAdminDB()
  const on = await db.select({ slug: product.slug }).from(product).where(and(inArray(product.id, [...card.keys()]), eq(product.organizationId, company.organizationId), eq(product.status, 'published')))
  // Slugs are unique per host, not across hosts: a slug's price shows only when the card's product is the one the public pages show (the oldest published)
  const shown = on.length
    ? await db.select({ id: product.id, slug: product.slug }).from(product).where(and(inArray(product.slug, on.map(p => p.slug)), eq(product.status, 'published'))).orderBy(asc(product.createdAt))
    : []
  const first = new Map<string, string>()
  for (const p of shown) if (!first.has(p.slug)) first.set(p.slug, p.id)
  return { prices: Object.fromEntries([...first].filter(([, id]) => card.has(id)).map(([slug, id]) => [slug, card.get(id)!])) as Record<string, number> }
})
