/**
 * Works out the client's address once (#359, D172) and hands it to
 * Better-Auth's rate limits and audit lines as `x-senchi-client-ip`, replacing
 * any copy the caller sent, so sign-in limits follow the same trust rules as
 * every other rate limit (`resolveClientIp()` in server/utils/rateLimit.ts).
 * Better-Auth groups IPv6 addresses by /64 itself.
 */
export default defineEventHandler((event) => {
  const ip = clientAddress(event) ?? ''
  event.node.req.headers['x-senchi-client-ip'] = ip
  // h3 keeps its own copy of the headers once something has read them
  ;(event as unknown as { _headers?: Headers })._headers?.set('x-senchi-client-ip', ip)
})
