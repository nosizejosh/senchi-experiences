import { z } from '../../../../../shared/app/utils/zod'
import { requireMoneyAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { csvRow } from '../../../../../booking/shared/utils/payouts'
import { ATLAS_CONSENTS, ATLAS_PAPERS, ATLAS_PHOTO_RIGHTS, ATLAS_SOURCES, ATLAS_STAGE_WORDS, ATLAS_TRIED, seasonWords } from '../../../../shared/utils/atlas'
import { packDayWords, rateWords } from '../../../../shared/utils/packs'
import { pinWords } from '../../../../shared/utils/scouts'
import { atlasExport } from '../../../utils/atlas'
import { heardOfAll } from '../../../utils/tips'

/**
 * POST /api/admin/atlas/export { ids?, reason } — entries as a file, with
 * their contacts, rates and test notes (#1109, D455): a sys-admin with
 * two-step sign-in, who says why. The download is written down before a line
 * is given, with the reason beside it: no line, no file.
 */
const body = z.object({ ids: z.array(z.uuid()).max(20_000).nullable().default(null), reason: z.string().trim().min(3).max(300) }).strict()
const HEAD = ['Name', 'Kind', 'Stage', 'Area', 'Pin', 'Contact', 'Phone', 'Heard from', 'Note on that', 'Rates', 'In writing', 'Days', 'Places', 'Season', 'Getting there', 'Papers', 'Where guests meet', 'Who may say yes', 'Their answer', 'On', 'Not for sale', 'Not to be photographed', 'Photo rights', 'Verified', 'Tried', 'Verdict', 'Notes on trying it', 'On the site as', 'Say first']
export default defineEventHandler(async (event) => {
  const me = await requireMoneyAdmin(event)
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Say why, in a few words (up to 300 characters).' })
  const lines = await atlasExport(me.id, input.data.reason, input.data.ids)
  // A tip led us to some of them: what to say first, as beside a number on its page (#1110, D507)
  const heard = await heardOfAll()
  setHeader(event, 'cache-control', 'private, no-store')
  setHeader(event, 'content-type', 'text/csv; charset=utf-8')
  setHeader(event, 'content-disposition', `attachment; filename="Atlas ${new Date().toISOString().slice(0, 10)}.csv"`)
  // A byte order mark first, so Excel reads the cedi sign
  return '\uFEFF' + [csvRow(HEAD), ...lines.map(({ facts: f, group, stage, area, kind }) => csvRow([
    f.name, kind, ATLAS_STAGE_WORDS[stage], area, f.pin ? pinWords(f.pin) : '', f.contactName, f.contactPhone, ATLAS_SOURCES[group[0].source], f.sourceNote,
    f.rates.map(r => `${r.label}: ${rateWords(r)}`).join('; '), f.rates.length ? f.rateInWriting ? 'Yes' : 'No' : '', packDayWords(f.days), f.places, [seasonWords(f.months), f.seasonNote].filter(Boolean).join('; '), f.accessNote, f.papers.map(p => `${ATLAS_PAPERS[p.kind]}${p.until ? ` until ${p.until}` : ''}`).join('; '), [f.meetingNote, f.meeting && pinWords(f.meeting)].filter(Boolean).join('; '),
    f.consentWho, ATLAS_CONSENTS[f.consent], f.consentOn, f.notForSale ? 'All of it' : f.notSold, f.notPhotographed, ATLAS_PHOTO_RIGHTS[f.photoRights], f.verifiedOn, f.triedOn, f.triedResult ? ATLAS_TRIED[f.triedResult] : '', f.triedNote, f.product?.name, f.contactPhone ? heard.get(group[0].id) ?? '' : ''
  ]))].join('\r\n') + '\r\n'
})
