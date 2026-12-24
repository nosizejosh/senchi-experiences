import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PARTNER_TYPES, PARTNER_TYPE_ITEMS, PARTNER_TYPE_LABEL } from '../../../layers/catalogue/shared/utils/partnerTypes'

const dir = join(process.cwd(), 'supabase/migrations')

/** The types the database accepts once every migration has run: the last definition of the check wins */
function typesInTheDatabase(): string[] {
  const definitions = readdirSync(dir).filter(f => f.endsWith('.sql')).sort()
    .flatMap(f => [...readFileSync(join(dir, f), 'utf8').matchAll(/partner_profile_type_check"? CHECK \(.*? in \(([^)]*)\)/g)])
  return [...definitions.at(-1)![1]!.matchAll(/'([a-z_]+)'/g)].map(m => m[1]!)
}

describe('partner types (#28, #94)', () => {
  it('include the four that supply the occasions\' add-ons', () => {
    for (const t of ['photographer', 'banner', 'food_trays', 'laundry']) expect(PARTNER_TYPES).toContain(t)
  })

  it('are exactly the ones the database accepts', () => {
    expect([...typesInTheDatabase()].sort()).toEqual([...PARTNER_TYPES].sort())
  })

  it('each have words for guests and for the picker', () => {
    expect(PARTNER_TYPE_ITEMS.map(i => i.value)).toEqual([...PARTNER_TYPES])
    for (const t of PARTNER_TYPES) expect(PARTNER_TYPE_LABEL[t], t).toBeTruthy()
    for (const i of PARTNER_TYPE_ITEMS) expect(i.label, i.value).toBeTruthy()
  })
})
