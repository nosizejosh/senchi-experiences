/**
 * The site's language (D58). English only until guest languages arrive
 * (#130: Twi, Ga, Ewe, Fante, French). Guest pages read this for <html lang>
 * and never load vue-i18n; the back office loads vue-i18n inside
 * BackofficeShell and follows this value (app/backoffice/i18n.ts).
 */
export const SITE_LOCALES = [
  { code: 'en', language: 'en-GH', name: 'English' }
] as const
export type SiteLocaleCode = typeof SITE_LOCALES[number]['code']

export function useSiteLocale() {
  return useState<string>('site-locale', () => 'en')
}

/**
 * Links stay as written: the site has no language prefix in its addresses
 * (no_prefix since D53). Kept so pages and the auth middleware don't change
 * when languages come back; if #130 adds prefixes, this is the one place to
 * change.
 */
export function useLocalePath() {
  return (path: string) => path
}
