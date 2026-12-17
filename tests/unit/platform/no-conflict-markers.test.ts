import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * No committed merge conflict markers (#519). On 16 Dec 2026 develop held
 * markers in docs/unreleased.md (from a merge in #509) and #464 had pushed
 * some in docs/decisions.md the day before; nothing caught either. This fails
 * when any tracked file has a line that starts with seven `<` or seven `>` and
 * a space, or a line that is only seven `=` inside such a block (a lone line
 * of `=` is a Markdown heading underline anywhere else, so it is left alone).
 */
const root = resolve(__dirname, '../../..')
const SEVEN = 7
const OPEN = '<'.repeat(SEVEN) + ' '
const CLOSE = '>'.repeat(SEVEN) + ' '
const MIDDLE = '='.repeat(SEVEN)

/** The 1-based lines of `text` that are conflict markers. */
function conflictMarkerLines(text: string): number[] {
  const found: number[] = []
  let inBlock = false
  text.split(/\r?\n/).forEach((line, i) => {
    if (line.startsWith(OPEN)) { inBlock = true; found.push(i + 1) }
    else if (line.startsWith(CLOSE)) { inBlock = false; found.push(i + 1) }
    else if (inBlock && line === MIDDLE) found.push(i + 1)
  })
  return found
}

function trackedFiles(): string[] {
  const out = execFileSync('git', ['ls-files', '-z'], { cwd: root, maxBuffer: 64 * 1024 * 1024 }).toString('utf8')
  return out.split('\0').filter(f => f && !f.startsWith('node_modules/') && !f.includes('/node_modules/'))
}

describe('no committed conflict markers (#519)', () => {
  it('finds markers in a conflicted file, and only there', () => {
    const conflicted = ['one', `${OPEN}HEAD`, 'ours', MIDDLE, 'theirs', `${CLOSE}feature/x`, 'two'].join('\n')
    expect(conflictMarkerLines(conflicted)).toEqual([2, 4, 6])
    expect(conflictMarkerLines(conflicted.replace(/\n/g, '\r\n'))).toEqual([2, 4, 6])
    // A heading underline, a marker with no space after it, and one inside a line are not conflicts
    expect(conflictMarkerLines(['Title', MIDDLE, `${'<'.repeat(SEVEN)}x`, `a ${OPEN}b`].join('\n'))).toEqual([])
    // A closing marker alone still counts, and ends the block
    expect(conflictMarkerLines([`${CLOSE}x`, MIDDLE].join('\n'))).toEqual([1])
  })

  it('has none in any tracked file', () => {
    const bad: string[] = []
    for (const file of trackedFiles()) {
      const path = join(root, file)
      if (!existsSync(path)) continue
      const buf = readFileSync(path)
      if (buf.includes(0)) continue // binary
      const lines = conflictMarkerLines(buf.toString('utf8'))
      if (lines.length) bad.push(`${file}: line ${lines.join(', ')}`)
    }
    expect(bad, `Conflict markers committed (resolve the merge, #519):\n${bad.join('\n')}`).toEqual([])
  })
})
