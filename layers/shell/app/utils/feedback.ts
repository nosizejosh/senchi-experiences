/**
 * Where the back office's Feedback goes (#371, D110): a tester to the Test
 * Lab, anyone else to an email to NUXT_APP_CONTACT_EMAIL with the page in the
 * subject, and Help when no contact address is set. Never outside our app.
 */
export function feedbackHref (opts: { tester: boolean, contactEmail?: string | null, path: string, helpPath: string }): string {
  if (opts.tester) return '/lab'
  const to = String(opts.contactEmail ?? '').trim()
  if (!/^[^\s@,;?]+@[^\s@,;?]+$/.test(to)) return opts.helpPath
  return `mailto:${to}?subject=${encodeURIComponent(`Feedback: ${opts.path}`)}`
}
