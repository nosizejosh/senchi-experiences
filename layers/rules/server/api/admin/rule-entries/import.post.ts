import { z } from '../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { readCsv } from '../../../../shared/measures/entries'
import { saveEntries } from '../../../entries/entries'
import { accraToday } from '../../../measures/series'

const body = z.object({ kind: z.enum(['cost', 'cash', 'spend']), csv: z.string().min(1).max(400_000), save: z.boolean().default(false) })
/** A year of daily spend for a handful of campaigns */
const ROWS_MAX = 4000

/**
 * POST /api/admin/rule-entries/import — a CSV of one kind (#1091, D432):
 * sys-admins only. Reads every row and says which it can't, by line, and why.
 * Keeps nothing unless `save` is true, and then only the rows it could read.
 */
export default defineEventHandler(async (event) => {
  const user = await requireSysAdmin(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Send the CSV and what it holds: cost, cash or spend' })
  const { entries, refused } = readCsv(b.data.kind, b.data.csv, accraToday())
  if (entries.length + refused.length > ROWS_MAX) throw createError({ statusCode: 413, statusMessage: `At most ${ROWS_MAX} rows at once` })
  const saved = b.data.save && entries.length ? await saveEntries(entries, { userId: user.id, how: 'csv' }) : null
  return { ready: entries.length, refused, saved }
})
