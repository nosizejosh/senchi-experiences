import { occasionAt } from './occasionAddress'

/**
 * The key a host's brand is listed under for a guest page (#142, D304):
 * 'p:<slug>' for an experience or stay, 'h:<slug>' for a host's own partner
 * page, 'o:<slug>' for an occasion; null for
 * pages a brand never touches. An occasion's address is one plain segment
 * (the named pages have no host's brand either, and no theme takes their
 * slug).
 */
export function storefrontKey(path: string): string | null {
  const clean = path.split(/[?#]/)[0]!.replace(/\/+$/, '')
  const product = clean.match(/^\/(?:experiences|stays)\/([a-z0-9-]+)$/)
  if (product) return `p:${product[1]}`
  const partner = clean.match(/^\/partners\/([a-z0-9-]+)$/)
  if (partner) return `h:${partner[1]}`
  const occasion = clean.match(/^\/([a-z0-9-]+)$/)
  return occasion ? `o:${occasionAt(occasion[1]!)}` : null
}
