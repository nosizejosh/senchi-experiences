import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const DIR = join(import.meta.dirname, '../../supabase/migrations')

/**
 * A migration's SQL by its name without the number, `migrationSql('ask_help_rules')`:
 * the chain may give it another number before it merges (#1133), so code never says one.
 */
export function migrationSql(name) {
  const found = readdirSync(DIR).filter(f => /^\d{4}_/.test(f) && f.slice(5) === `${name}.sql`)
  if (found.length !== 1) throw new Error(`${found.length} migrations are called ${name}`)
  return readFileSync(join(DIR, found[0]), 'utf8')
}
