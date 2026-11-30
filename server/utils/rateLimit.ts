/**
 * A small in-memory rate limiter for public form routes (interest sign-up).
 * One Railway instance in Phase 0, so memory is enough (D21 keeps auth rate
 * limiting in memory too). Keys never contain contact details: callers pass
 * the client IP or a hash.
 */
const hits = new Map<string, number[]>()

/** True if `key` has made fewer than `max` calls in the last `windowMs`; records this call */
export function allowRequest(key: string, max: number, windowMs: number): boolean {
  const now = Date.now()
  const recent = (hits.get(key) ?? []).filter(t => now - t < windowMs)
  if (recent.length >= max) {
    hits.set(key, recent)
    return false
  }
  recent.push(now)
  hits.set(key, recent)
  if (hits.size > 10_000) {
    for (const [k, v] of hits) if (!v.some(t => now - t < windowMs)) hits.delete(k)
  }
  return true
}

/** The client's IP behind Railway and Cloudflare */
export function clientIp(event: Parameters<typeof getRequestIP>[0]): string {
  return getRequestHeader(event, 'cf-connecting-ip') || getRequestIP(event, { xForwardedFor: true }) || 'unknown'
}
