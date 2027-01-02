/**
 * How long the seeds' test stock is loaded (#1014, D543): the made-up lodges,
 * pick-ups and walk, Senchi's units, the in-stay menu and the stock photos.
 *
 * On staging each ends on the day its file gives. A database made for the
 * checks (NODE_ENV=test) counts from the day it is seeded instead: two dozen
 * checks use that stock, and CI seeds an empty database every time, so from
 * 8 February 2027 they would all have failed, three weeks before launch.
 * Production loads none of it, whatever this says (NUXT_SITE_ENV, D132).
 */
export const TEST_STOCK_DAYS = 90

const day = ms => new Date(ms).toISOString().slice(0, 10)

/** The day the stock ends: the file's, or 90 days from today where the checks run */
export const stockEnds = (fixed, { env = process.env, now = Date.now() } = {}) =>
  env.NODE_ENV === 'test' ? day(now + TEST_STOCK_DAYS * 864e5) : fixed

/** Whether stock that the file ends on `fixed` is loaded today */
export const stockOn = (fixed, { env = process.env, now = Date.now() } = {}) => day(now) < stockEnds(fixed, { env, now })
