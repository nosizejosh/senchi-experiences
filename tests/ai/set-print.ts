/**
 * A fingerprint of a desk's cases, the checks they are held to, the code
 * between a case and the model, and the words its tools answer in (#1199, D438). A run on file counts only for
 * the ones it ran, so a case or a check changed since asks for a new run.
 * Read from the files, from the repository's root: `scripts/ai-test.mjs` and
 * the unit tests both run there.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { AiDeskId } from '../../layers/concierge/shared/utils/aiDesks'

const SHARED = ['tests/ai/cases.ts', 'tests/ai/run.ts', 'tests/ai/engine.ts', 'tests/ai/sets/build.ts', 'layers/concierge/server/utils/conciergeModels.ts', 'layers/concierge/server/utils/deskCall.ts', 'layers/concierge/server/utils/conciergeTools.ts', 'layers/concierge/server/utils/deskTools.ts', 'layers/concierge/server/lib/quoteWords.ts']
/** What else a desk's cases are made of, or held to: its own work beside the gateway's */
const MORE: Partial<Record<AiDeskId, string[]>> = {
  // Leads for the atlas (#1111): what the desk is asked, and what is kept of its answer
  supply: ['layers/field/shared/utils/atlasDiscovery.ts'],
  sales: ['tests/ai/sets/salesWork.ts', 'layers/pipeline/server/lib/salesDeskWork.ts', 'layers/pipeline/shared/utils/salesDesk.ts'],
  growth: ['tests/ai/sets/growthWork.ts', 'layers/memories/server/lib/contentQueueWork.ts', 'layers/memories/shared/utils/contentQueue.ts', 'layers/memories/shared/utils/contentQueueRules.ts', 'layers/pipeline/shared/utils/salesDesk.ts']
}
export const setFiles = (desk: AiDeskId) => [...SHARED, `tests/ai/sets/${desk}.ts`, ...(MORE[desk] ?? [])]

/** Windows checks files out with other line endings: the same words are the same set */
export function setPrint(desk: AiDeskId, read = (file: string) => readFileSync(file, 'utf8')): string {
  const h = createHash('sha256')
  for (const f of setFiles(desk)) h.update(`${f}\n${read(f).replace(/\r\n/g, '\n')}\n`)
  return h.digest('hex')
}
