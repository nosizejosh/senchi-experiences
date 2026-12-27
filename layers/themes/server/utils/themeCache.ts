import { publicVersion } from '../../../catalogue/server/utils/publicCache'

/**
 * How an occasion's page is kept for guests: 5 minutes, then made again
 * behind the next visit. `clearPublicCaches()` clears it by this name when an
 * occasion is published or the catalogue changes: #880 changed the key in the
 * route alone, and publishing stopped reaching guests (#898).
 */
export const THEME_PAGE = {
  name: 'theme-by-slug',
  maxAge: 300,
  swr: true,
  // Prefixed: Nitro keeps the calls in flight in a plain object, so a slug
  // that is an Object property name (`/constructor`) found a "pending" call
  // that was never made and threw (#880, docs/learnings.md)
  getKey: (slug: string) => `slug-${slug}.${publicVersion()}`
}
