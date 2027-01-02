import { eq, inArray } from 'drizzle-orm'
import { occasionAt } from '../../layers/themes/shared/utils/occasionAddress'
import { organization, theme } from '../database/schema'
import { getAdminDB } from './db-admin'

/** Addresses no organisation may take: the app's own pages, and names that would pass for 82Brands (#68) */
export const RESERVED_SLUGS = [
  'accept-invitation', 'admin', 'api', 'app', 'around', 'at', 'auth', 'billing', 'booking', 'checkout', 'dashboard', 'docs', 'experiences', 'forgot-password', 'gate', 'gift', 'guide', 'help', 'host', 'in', 'lab', 'live', 'login', 'logout', 'mcp',
  'memories',
  'near', 'o', 'official', 'organise', 'organiser', 'organisers', 'organiser-agreement', 'partners', 'pickup', 'pin', 'plan', 'pricing', 'privacy', 'reset-password', 'saved', 'scout', 'sign', 'scouts', 'settings', 'signin', 'signout', 'signup', 'staff', 'stays', 'support', 'system', 'terms',
  'hunt', 'trail', 'trip', 'upgrade', 'www'
]

/**
 * Why an organisation can't use this address, or null when it can: one rule
 * for sign-up, 82Brands' own form and Better-Auth's create (#68). An occasion's
 * address is refused too, so an organisation never shadows a guest page.
 */
export async function slugProblem(slug: string): Promise<string | null> {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length < 2 || slug.length > 48) return 'Use 2 to 48 lowercase letters, numbers and dashes for the address.'
  if (RESERVED_SLUGS.includes(slug) || slug.replaceAll('-', '').includes('82brand')) return 'That address is reserved. Choose another.'
  const db = getAdminDB()
  const [org] = await db.select({ id: organization.id }).from(organization).where(eq(organization.slug, slug)).limit(1)
  const [occasion] = org ? [] : await db.select({ id: theme.id }).from(theme).where(inArray(theme.slug, [slug, occasionAt(slug)])).limit(1)
  return org || occasion ? 'That address is already used. Choose another.' : null
}
