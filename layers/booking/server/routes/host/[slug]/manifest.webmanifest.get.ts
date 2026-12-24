/**
 * GET /host/:slug/manifest.webmanifest — public (#66, D312): the host app's
 * own manifest, so it installs beside the guest app and opens on this host's
 * Today. Built from the address alone: it says nothing about the host.
 */
export default defineEventHandler((event) => {
  const slug = getRouterParam(event, 'slug') ?? ''
  if (!/^[a-z0-9-]{1,60}$/.test(slug)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  setHeader(event, 'content-type', 'application/manifest+json')
  setHeader(event, 'cache-control', 'no-cache')
  const icon = (src: string, sizes: string, purpose: string) => ({ src, sizes, type: 'image/png', purpose })
  return {
    id: `/host/${slug}`, name: 'Today for hosts', short_name: 'Today', lang: 'en-GH', start_url: `/host/${slug}`, scope: '/host/', display: 'standalone', orientation: 'portrait',
    background_color: '#f7f7f8', theme_color: '#ad3d14',
    icons: [icon('/icons/icon-192.png', '192x192', 'any'), icon('/icons/icon-512.png', '512x512', 'any'), icon('/icons/icon-maskable-512.png', '512x512', 'maskable')]
  }
})
