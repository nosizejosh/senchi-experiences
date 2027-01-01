import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/**
 * When the build a server was started from was made (#1362, D521): the `date`
 * in `.output/nitro.json`, two folders up from `server/index.mjs`. Null with no
 * build there, as on a dev server.
 */
export function readBuildStamp(entry: string | undefined): string | null {
  if (!entry) return null
  try {
    return JSON.parse(readFileSync(join(dirname(entry), '../nitro.json'), 'utf8')).date ?? null
  }
  catch {
    return null
  }
}
