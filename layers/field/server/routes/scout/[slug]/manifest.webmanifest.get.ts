/**
 * GET /scout/:slug/manifest.webmanifest — public (#1103, D443): scout mode's
 * own manifest, so it installs on a phone beside the guest app. Built from
 * the address alone: it says nothing about anyone.
 */
export default defineEventHandler((event) => {
  const slug = getRouterParam(event, 'slug') ?? ''
  if (!/^[a-z0-9-]{1,60}$/.test(slug)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  setHeader(event, 'content-type', 'application/manifest+json')
  setHeader(event, 'cache-control', 'no-cache')
  const icon = (src: string, sizes: string, purpose: string) => ({ src, sizes, type: 'image/png', purpose })
  return {
    id: `/scout/${slug}`, name: 'Scout', short_name: 'Scout', lang: 'en-GH', start_url: `/scout/${slug}`, scope: '/scout/', display: 'standalone', orientation: 'portrait',
    background_color: '#f7f7f8', theme_color: '#ad3d14',
    icons: [icon('/icons/icon-192.png', '192x192', 'any'), icon('/icons/icon-512.png', '512x512', 'any'), icon('/icons/icon-maskable-512.png', '512x512', 'maskable')]
  }
})
