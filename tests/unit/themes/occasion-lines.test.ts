import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * What an occasion that sells a night says about where it is (the brief,
 * #646): Senchi is 15 minutes from the lake, so a stay is at Senchi or near
 * the Volta, never by, on or at it. A day out is at the lake and may say so.
 * `where-senchi-is.test.ts` reads the app and the manual; this, the seeds.
 */
interface Theme { slug: string, name: string, tagline: string, summary: string, intro: string, seo: { title: string, description: string }, faqs?: Array<{ q: string, a: string }> }
const themes = (JSON.parse(readFileSync(join(__dirname, '../../../seeds/themes.json'), 'utf8')) as { themes: Theme[] }).themes
const STAYS = ['stay-by-the-volta', 'romantic-weekend', 'honeymoon', 'wellness-reset']
const onTheWater = /\b(by|on|at|beside) the (lake|water|volta)\b|lakeside|waterfront|lakefront/i
/** Theirs are real: a cruise and an afternoon out on the lake */
const outing = /\b(a )?(lake )?(cruise|afternoon) on the (lake|water|volta)\b/gi

describe('occasions that sell a night', () => {
  it.each(STAYS)('%s never says the stay is on the water', (slug) => {
    const t = themes.find(x => x.slug === slug)!
    const lines = [t.tagline, t.summary, t.intro, t.seo.title, t.seo.description, ...(t.faqs ?? []).flatMap(f => [f.q, f.a])]
    // The occasion's own name is a decision of its own (#646)
    expect(lines.filter(l => onTheWater.test(l.replaceAll(t.name, '').replace(outing, '')))).toEqual([])
  })
})
