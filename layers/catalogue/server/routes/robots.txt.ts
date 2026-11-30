/**
 * robots.txt: everyone may crawl the public pages; AI search and assistants are named and welcome (D34); the back office, checkout, bookings and the API are off limits. Replaces public/robots.txt so the Sitemap line can carry the site's address.
 * Public by design: it carries only what the public pages already show.
 */
export default defineEventHandler(async (event) => {
  setHeader(event, 'content-type', 'text/plain; charset=utf-8')
  setHeader(event, 'cache-control', 'public, max-age=600')
  return robotsTxt(geoSite(event))
})
