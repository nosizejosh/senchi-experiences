/**
 * Re-skins the whole page with a theme (#25, TRD Front end): writes the
 * theme's CSS variables and data-theme on <html>, server-side, so the first
 * paint already has the theme's look and nothing flashes.
 *
 * Call it from a guest page with the theme's slug and tokens; pass null to
 * return to the site's default look.
 */
export function useThemeSkin(theme: MaybeRefOrGetter<{ slug: string, tokens: Partial<ThemeTokens> | null } | null | undefined>) {
  useHead(() => {
    const t = toValue(theme)
    return {
      htmlAttrs: {
        // Design system mode (D36): every guest page is in guest mode
        'data-mode': 'guest',
        'data-theme': t?.slug ?? 'default',
        'style': themeStyle(t?.tokens ?? null)
      }
    }
  })
}
