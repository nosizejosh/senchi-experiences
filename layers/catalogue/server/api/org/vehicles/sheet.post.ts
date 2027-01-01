import { allowRequest } from '~~/server/utils/rateLimit'

/**
 * POST /api/org/vehicles/sheet?slug= — save the rows of a spreadsheet that are ready, or one price for several cars
 * (#1119, D529). Its owners and admins. Each row is answered by itself: saved, or what stopped it. The file never
 * comes here; only the cars read from it do, checked as a car typed by hand is
 */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireFleet(event, { write: true })
  const b = await readFleetBody(event, sheetBody, 'Check the rows')
  const { rules } = await fleetSettings(org)
  if (b.rows.length > rules.sheetRows) throw createError({ statusCode: 413, statusMessage: `Save up to ${rules.sheetRows} cars at once.` })
  if (new Set(b.rows.map(r => r.key)).size !== b.rows.length) throw createError({ statusCode: 400, statusMessage: 'Each row needs a key of its own' })
  if (!allowRequest(`vehicle-sheet:${org.id}`, 30, 600_000)) throw createError({ statusCode: 429, statusMessage: 'That is a lot of saves. Wait a few minutes, then try again.' })
  return { rows: await saveSheet(org, b.rows, b.reason, user.id) }
})
