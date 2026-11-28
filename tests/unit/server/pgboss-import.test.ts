// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { PgBoss } from 'pg-boss'

// Guards against `import PgBoss from 'pg-boss'`: pg-boss 12 has no default
// export, so a default import is undefined and the server crashes at startup.
describe('pg-boss import', () => {
  it('exposes PgBoss as a named export constructor', () => {
    expect(typeof PgBoss).toBe('function')
  })
})
