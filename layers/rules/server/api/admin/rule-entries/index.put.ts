import { z } from '../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { amountFrom, asTag } from '../../../../shared/measures/entries'
import { saveEntries, type ToSave } from '../../../entries/entries'

const body = z.object({ entries: z.array(z.object({ kind: z.enum(['cost', 'cash', 'spend']), day: z.string().max(10), line: z.string().max(60), campaign: z.string().max(60).default(''), amount: z.string().max(30), basedOn: z.string().uuid().nullable().optional() })).min(1).max(40) })

/**
 * PUT /api/admin/rule-entries — what was typed (#1091, D432): sys-admins only.
 * Amounts are text in cedis, read to the pesewa here, never by the browser.
 * All are kept or none (422 says which can't be). An amount already there is
 * corrected, and what it was stays on record; with `basedOn`, only if it is
 * still the one the page showed (409).
 */
export default defineEventHandler(async (event) => {
  const user = await requireSysAdmin(event)
  const b = body.safeParse(await readBody(event).catch(() => null))
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Send what to enter: its kind, day, line and amount' })
  const entries = b.data.entries.map((e): ToSave => {
    const amountPesewas = amountFrom(e.amount)
    if (amountPesewas == null) throw createError({ statusCode: 422, statusMessage: `"${e.amount}" isn't an amount in cedis, such as 1234.50` })
    return { kind: e.kind, day: e.day, line: e.kind === 'spend' ? asTag(e.line) : e.line, campaign: asTag(e.campaign), amountPesewas, basedOn: e.basedOn }
  })
  const keys = entries.map(e => `${e.kind} ${e.day} ${e.line} ${e.campaign}`)
  if (new Set(keys).size !== keys.length) throw createError({ statusCode: 422, statusMessage: 'Two amounts for the same thing. Send one.' })
  return saveEntries(entries, { userId: user.id, how: 'typed' })
})
