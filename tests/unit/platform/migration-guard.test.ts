import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The migration guard's pattern (`.github/workflows/migration-guard.yml`)
 * against sample statements: what needs Josh's `destructive-migration-approved`
 * label (D29, D88), a dropped constraint included even when it is added back
 * (#347, D173). The guard reads each file as one line.
 */
const yml = readFileSync(join(import.meta.dirname, '../../../.github/workflows/migration-guard.yml'), 'utf8')
const posix = /grep -oEi '([^']+)'/.exec(yml)?.[1] ?? ''
const destructive = new RegExp(posix.replaceAll('[[:space:]]', '\\s'), 'i')
const flags = (sql: string) => destructive.test(sql.replaceAll('\n', ' '))

describe('migration guard (#347, D173)', () => {
  it('finds its pattern in the workflow', () => {
    expect(posix).toContain('CONSTRAINT')
  })
  it('flags drops, renames, retypes and truncates, a dropped constraint too', () => {
    for (const sql of [
      'DROP TABLE "x";',
      'ALTER TABLE "x" DROP COLUMN "y";',
      'ALTER TABLE "interest_signup" DROP CONSTRAINT "interest_signup_theme_id_theme_id_fk";',
      'ALTER TABLE "x" DROP CONSTRAINT IF EXISTS "y" CASCADE;',
      'ALTER TABLE "x"\n  DROP\n  CONSTRAINT "y";',
      'ALTER TABLE "x" RENAME COLUMN "a" TO "b";',
      'ALTER TABLE "x" ALTER COLUMN "a" SET DATA TYPE integer;',
      'TRUNCATE "x";'
    ]) expect(flags(sql), sql).toBe(true)
  })
  it('lets additions through', () => {
    for (const sql of [
      'ALTER TABLE "x" ADD COLUMN "y" text;',
      'CREATE TABLE "x" ("id" uuid PRIMARY KEY);',
      'ALTER TABLE "x" ADD CONSTRAINT "y" FOREIGN KEY ("a") REFERENCES "z"("id") ON DELETE restrict;',
      'CREATE INDEX "x_idx" ON "x" ("a");'
    ]) expect(flags(sql), sql).toBe(false)
  })
})
