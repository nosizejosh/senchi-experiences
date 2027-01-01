import { guideAreaPath, placesWords, type GuideArea } from '../../shared/utils/guide'

/**
 * An area's guide for its page (#1128, D514): read, or a 404, and what search
 * engines and assistants are told. One address for each area, whatever was
 * asked on it; `/guide` itself is the area with most to book, so it gives
 * that area's address as its own.
 */
export async function useGuideArea(from: string) {
  // Asked for before the wait: after it, a composable no longer knows whose page this is
  const brand = useSiteBrand()
  const site = useGeoSite()
  const nuxt = useNuxtApp()
  useThemeSkin(null)
  const { data, error } = await useFetch<GuideArea>(from)
  if (error.value || !data.value) throw createError({ statusCode: error.value?.statusCode === 429 ? 429 : 404, statusMessage: error.value?.statusCode === 429 ? 'Too many requests. Try again in a minute.' : 'Page not found', fatal: true })
  const area = computed(() => data.value!)
  const now = computed(() => area.value.places.filter(p => p.bookable).length)
  const description = computed(() => {
    const n = area.value.places.length
    if (!n) return `I've only just started around ${area.value.near}. I find each place and try it before I sell it.`
    return `Things to do near ${area.value.near} in Ghana: ${placesWords(n)}${now.value ? `, ${now.value} you can book today` : ''}. ${area.value.kinds.map(k => k.name.toLowerCase()).join(', ')}.`
  })
  nuxt.runWithContext(() => {
    useSeoMeta({
      title: () => `The guide: ${area.value.name} · ${brand.name}`,
      description: () => description.value,
      ogTitle: () => `What do you feel like near ${area.value.near}?`,
      ogDescription: () => description.value,
      // An area with nothing in it yet has nothing to be found by
      robots: () => area.value.places.length ? 'index, follow' : 'noindex, follow'
    })
    useHead(() => ({
      titleTemplate: null,
      link: area.value.slug ? [{ rel: 'canonical', href: `${site.origin}${guideAreaPath(area.value.slug)}` }] : [],
      script: (area.value.slug && area.value.places.length ? ldScript(guideAreaLd(site, area.value, description.value)) : []) as never
    }))
  })
  return area
}
