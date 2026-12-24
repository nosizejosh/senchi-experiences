/**
 * Security headers on every response (D27). The content security policy is
 * added to each HTML page by server/plugins/zz.csp.ts (D109), because it lists
 * that page's inline scripts by hash.
 *
 * Permissions-Policy: our own pages may ask for the camera (the treasure trail),
 * the microphone (talking to the planner) and the place (Near me, Tell me when I
 * arrive, the trail); a page inside ours never may. The browser still asks the
 * person each time, and only after a tap (D37). It was `=()` for all three until
 * D287, which refused them on every page without asking.
 */
export default defineEventHandler((event) => {
  setResponseHeaders(event, {
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=(self), payment=()',
    'Cross-Origin-Opener-Policy': 'same-origin'
  })
})
