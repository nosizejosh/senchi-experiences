/**
 * A fingerprint of a desk's cases, the checks they are held to, the code
 * between a case and the model, and the words its tools answer in (#1199, D438). A run on file counts only for
 * the ones it ran, so a case or a check changed since asks for a new run.
 * Read from the files, from the repository's root: `scripts/ai-test.mjs` and
 * the unit tests both run there.
 */
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import type { AiDeskId } from '../../layers/concierge/shared/utils/aiDesks'

const SHARED = ['tests/ai/cases.ts', 'tests/ai/run.ts', 'tests/ai/engine.ts', 'tests/ai/sets/build.ts', 'layers/concierge/server/utils/conciergeModels.ts', 'layers/concierge/server/utils/deskCall.ts', 'layers/concierge/server/utils/conciergeTools.ts', 'layers/concierge/server/utils/deskTools.ts', 'layers/concierge/server/lib/quoteWords.ts']
/** What else a desk's cases are made of, or held to: its own work beside the gateway's */
const MORE: Partial<Record<AiDeskId, string[]>> = {
  // Leads for the atlas (#1111), and the week's field reports (#1328): what the desk is asked, and what is kept of its answer
  supply: ['layers/field/shared/utils/atlasDiscovery.ts', 'layers/field/shared/utils/fieldReportGroups.ts', 'layers/shared/shared/utils/knownNames.ts'],
  sales: ['tests/ai/sets/salesWork.ts', 'layers/pipeline/server/lib/salesDeskWork.ts', 'layers/pipeline/shared/utils/salesDesk.ts'],
  growth: ['tests/ai/sets/growthReply.ts', 'layers/booking/shared/utils/reviewReplyDesk.ts', 'layers/shared/shared/utils/knownNames.ts', 'tests/ai/sets/growthWork.ts', 'layers/memories/server/lib/contentQueueWork.ts', 'layers/memories/shared/utils/contentQueue.ts', 'layers/memories/shared/utils/contentQueueRules.ts', 'layers/pipeline/shared/utils/salesDesk.ts']
}
/** The photos a desk's cases show, each a file of its own: another picture is another set (#1264) */
const photosDir = (desk: AiDeskId) => `tests/ai/photos/${desk}`
const isPhoto = (file: string) => file.startsWith('tests/ai/photos/')
export const photoFile = (desk: AiDeskId, name: string) => readFileSync(`${photosDir(desk)}/${name}`)
const photosOf = (desk: AiDeskId) => existsSync(photosDir(desk)) ? readdirSync(photosDir(desk)).sort().map(f => `${photosDir(desk)}/${f}`) : []
export const setFiles = (desk: AiDeskId) => [...SHARED, `tests/ai/sets/${desk}.ts`, ...(MORE[desk] ?? []), ...photosOf(desk)]

/** Windows checks files out with other line endings: the same words are the same set */
export function setPrint(desk: AiDeskId, read = (file: string) => readFileSync(file, isPhoto(file) ? 'base64' : 'utf8')): string {
  const h = createHash('sha256')
  for (const f of setFiles(desk)) h.update(`${f}\n${read(f).replace(/\r\n/g, '\n')}\n`)
  return h.digest('hex')
}
