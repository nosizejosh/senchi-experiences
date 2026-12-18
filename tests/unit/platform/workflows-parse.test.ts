import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

/**
 * Batch 3 retro (D87): a smoke step named "Deleting a person: …" broke the
 * whole workflow's YAML, and only a local parse caught it. Every workflow must
 * parse, and every step must have a run or a uses.
 */
const dir = join(__dirname, '../../../.github/workflows')
describe('workflows are valid YAML', () => {
  for (const f of readdirSync(dir).filter(n => /\.ya?ml$/.test(n))) {
    it(f, () => {
      const doc = parse(readFileSync(join(dir, f), 'utf8'))
      expect(doc.jobs).toBeTruthy()
      for (const [job, def] of Object.entries<{ steps?: { name?: string, run?: string, uses?: string }[] }>(doc.jobs)) {
        for (const step of def.steps ?? []) expect(step.run ?? step.uses, `${f} ${job}: step "${step.name}"`).toBeTruthy()
      }
    })
  }
})
