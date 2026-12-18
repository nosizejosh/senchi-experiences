/**
 * The link window (#62, D171): how long a partner's or campaign link counts,
 * a setting in System → Gift cards and codes. Read once per page on the
 * server, so the guest layout and the Book sheet use it from the first paint
 * and the phone keeps tags exactly as long as the privacy notice says. A
 * failure keeps the first value (30 days). Imports nothing.
 */
export default defineNuxtPlugin(async () => {
  const linkDays = useState<number>('link-days', () => 30)
  const site = await $fetch<{ linkDays: number }>('/api/codes/site').catch(() => null)
  if (site && Number.isInteger(site.linkDays) && site.linkDays > 0) linkDays.value = site.linkDays
})
