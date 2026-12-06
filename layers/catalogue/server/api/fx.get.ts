/**
 * GET /api/fx — public (#195). Pounds, dollars and euros per cedi for the
 * guest pages' approximate prices. No guest data; nothing to authorise. When
 * the rate source is down it answers with no rates, and pages show cedis alone.
 */
export default defineEventHandler(async (event) => {
  setHeader(event, 'cache-control', 'public, max-age=3600')
  try {
    return await loadFxRates()
  } catch {
    return { rates: {}, updated: null }
  }
})
