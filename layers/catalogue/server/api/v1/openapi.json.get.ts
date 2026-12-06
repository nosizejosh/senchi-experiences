/** GET /api/v1/openapi.json — public (#118): the OpenAPI 3.1 description of v1 */
export default defineEventHandler((event) => {
  setHeader(event, 'cache-control', 'public, max-age=3600')
  return openApiSpec(geoSite(event).origin)
})
