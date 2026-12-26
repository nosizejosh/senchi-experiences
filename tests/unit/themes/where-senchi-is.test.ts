import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { execSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'

/**
 * Where Senchi is, and how to say it (#646; the brief): a walled garden retreat
 * on the Accra–Akosombo road, about 90 minutes from Accra and 15 minutes from the
 * lake. Never lakeside, waterfront or on the lake, and never "two hours from
 * Accra". This reads every word a guest, a partner or an AI agent can see in the
 * app and the manual. Cruises, lunches and days "on the Volta" are at the lake,
 * through partners, and are fine. The occasion once called "A stay by the Volta"
 * is "A stay at Senchi" (D356). The planner's and the home
 * page's own lines are here too (#782): no guest sleeps, slows down or waits
 * "by the lake", since what I offer them is at Senchi or a lodge near it.
 * The occasions' own words are here too (`seeds/themes.json`, #842): a day out,
 * a cruise or a lunch is at the lake and says so; rest and a stay are not.
 */
const root = join(__dirname, '../../..')
const files = [...execSync('git ls-files -- "layers/*/app/**" "layers/*/shared/**" "layers/*/server/mcp/**" "app/pages/**" "docs/manual/**" "layers/catalogue/shared/utils/geo.ts"', { cwd: root }).toString().split('\n').filter(f => /\.(vue|ts|md)$/.test(f)), 'seeds/themes.json']
const forbidden: [RegExp, string][] = [
  [/two hours from Accra/i, 'Senchi is about 90 minutes from Accra'],
  [/Senchi on the (Volta|lake)/i, 'Senchi is near the Volta, not on it'],
  [/(lakeside|waterfront|lakefront) (retreat|flat|house|garden|stay at Senchi)/i, 'the retreat is a walled garden, never lakeside'],
  [/(night|nights|day|stays?) by the Volta\b/i, 'a night or a day is at Senchi, or near the Volta (D356)'],
  [/See you by the Volta/, 'see you at Senchi'],
  [/(sleep|stay over|slow down|sit|doing nothing) by the (lake|water)\b/i, 'the night and the free time are at Senchi or a lodge, 15 minutes from the lake (#782)'],
  [/days by the lake end/i, 'a stay follows any day out, not only one at the lake (#782)'],
  [/(free|somewhere) by the lake\b/i, 'the stays are not by the lake (#782)'],
  [/(massage|rest|quiet|quiet time|time|lodge|weekends?|honeymoon) by the (lake|water|Volta)\b/i, 'rest and the lodge are at Senchi, near the Volta (#842)'],
]

describe('where Senchi is, in every word guests and agents read (#646)', () => {
  it('reads the occasions\' own words, and lets a day out be by the lake (#842)', () => {
    expect(files).toContain('seeds/themes.json')
    const caught = (line: string) => forbidden.some(([re]) => re.test(line))
    // The lines #842 found, and the days out that are true
    expect(['Sleep by the lake and plan the days around it.', 'Rest, quiet and a massage by the lake. Coming soon.', 'simple food and time by the water'].filter(l => !caught(l))).toEqual([])
    expect(['A day by the lake for teams of 10 to 40.', 'A family day by the lake for the graduate.', 'Mark the date by the water.'].filter(caught)).toEqual([])
  })

  it('never says two hours, lakeside, waterfront or on the lake, nor that a night is by the Volta', () => {
    const bad: string[] = []
    for (const f of files) {
      const text = readFileSync(join(root, f), 'utf8')
      for (const [re, why] of forbidden) {
        const m = text.match(re)
        if (m) bad.push(`${f}: "${m[0]}" (${why})`)
      }
    }
    expect(bad).toEqual([])
  })
})
