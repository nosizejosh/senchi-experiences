/**
 * A page's route as the feature map writes it, from the router's record path,
 * for the "?" button (#332): `/admin/:tenant_slug()/catalogue/products/:id()`
 * → `/admin/[tenant_slug]/catalogue/products/[id]`; `/lab/help/:slug?` →
 * `/lab/help/[[slug]]`.
 */
export function routePattern(recordPath: string) {
  return recordPath
    .replace(/:(\w+)\(\.\*\)\*/g, '[...$1]')
    .replace(/:(\w+)(?:\([^)]*\))?\?/g, '[[$1]]')
    .replace(/:(\w+)(?:\([^)]*\))?/g, '[$1]')
    .replace(/(.)\/$/, '$1')
}
