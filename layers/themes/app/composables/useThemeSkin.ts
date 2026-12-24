/**
 * Re-skins the whole page with a theme (#25, TRD Front end): writes the
 * theme's CSS variables, data-theme and its motion mood (data-motion, #113)
 * on <html>, server-side, so the first
 * paint already has the theme's look and nothing flashes.
 *
 * Call it from a guest page with the theme's slug and tokens; pass null to
 * return to the site's default look.
 */
export function useThemeSkin(theme: MaybeRefOrGetter<{ slug: string, tokens: Partial<ThemeTokens> | null, /** More variables, such as a host brand's (#142) */ extra?: string } | null | undefined>) {
  useHead(() => {
    const t = toValue(theme)
    // How the page moves (#113): the occasion's mood, Still on quiet occasions
    const mood = motionOf(t?.slug, t?.tokens)
    return {
      htmlAttrs: {
        // Design system mode (D36): every guest page is in guest mode
        'data-mode': 'guest',
        'data-theme': t?.slug ?? 'default',
        'data-motion': mood,
        'style': [themeStyle(t?.tokens ?? null), motionStyle(mood), t?.extra].filter(Boolean).join('; ')
      }
    }
  })
}
