/**
 * The site's public address and booking state, for JSON-LD on guest pages
 * (#117). The same values the server routes use (geoSite), so links in the
 * page's structured data match the sitemap.
 */
export function useGeoSite(): GeoSite {
  const pub = useRuntimeConfig().public
  return {
    origin: trimOrigin((pub.baseURL as string | undefined) || useRequestURL().origin),
    appName: (pub.appName as string | undefined) || 'Senchi Experiences',
    bookingOpen: !!pub.bookingOpen,
    bookingOpensText: (pub.bookingOpensText as string | undefined) || 'February 2027',
    // The WhatsApp line a person answers (#189), for the agency's contact point in JSON-LD (#50)
    whatsapp: normalisePhone(String(pub.supportWhatsapp ?? '')) || null
  }
}
