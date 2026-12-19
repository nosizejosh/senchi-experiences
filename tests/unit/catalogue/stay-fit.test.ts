import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { cleanStayFit, STAY_FEELS } from '../../../layers/catalogue/shared/utils/stayFit'

/* Who a stay suits, as the back office saves it (#208, D263) */
const themes = (JSON.parse(readFileSync(join(__dirname, '../../../seeds/themes.json'), 'utf8')).themes as Array<{ slug: string }>).map(t => t.slug)
const stays = JSON.parse(readFileSync(join(__dirname, '../../../seeds/test-stays.json'), 'utf8'))

describe('cleanStayFit', () => {
  it('keeps every seeded stay\'s fit as it is (order aside), so saving the page changes nothing', () => {
    const feelOrder = STAY_FEELS.map(f => f.value)
    for (const p of [...stays.hostUnits, ...stays.lodges.map((l: { product: unknown }) => l.product)]) {
      const out = cleanStayFit(p.fit, themes, p.maxGuests)
      expect(out, p.slug).toEqual({ fit: { ...p.fit, suits: [...p.fit.suits].sort(), feel: feelOrder.filter(f => p.fit.feel.includes(f)) } })
    }
  })

  it('saves the studio\'s seeded fit in the order the page shows it', () => {
    const studio = stays.hostUnits.find((u: { slug: string }) => u.slug === 'senchi-f4-studio')
    expect(cleanStayFit(studio.fit, themes, 2)).toEqual({ fit: {
      suits: ['business-trip', 'lake-day-out', 'stay-by-the-volta', 'wellness-reset'],
      feel: ['quiet', 'solo', 'work'], band: 'light', together: 'senchi-retreat', comfortableFor: 1
    } })
  })

  it('saves an empty fit as {} so the seed never fills it again', () => {
    expect(cleanStayFit({ suits: [], feel: [], band: null, together: null, comfortableFor: null }, themes, 2)).toEqual({ fit: {} })
    expect(cleanStayFit({}, themes, null)).toEqual({ fit: {} })
  })

  it('refuses an occasion that does not exist', () => {
    expect(cleanStayFit({ suits: ['romantic-weekend', 'beach-party'] }, themes, 2)).toEqual({ error: 'No occasion called beach-party' })
  })

  it('drops repeats and sorts occasions; puts feel in its usual order', () => {
    expect(cleanStayFit({ suits: ['honeymoon', 'business-trip', 'honeymoon'], feel: ['work', 'quiet'] }, themes, 2))
      .toEqual({ fit: { suits: ['business-trip', 'honeymoon'], feel: ['quiet', 'work'] } })
  })

  it('refuses a feel or band it does not know', () => {
    expect(cleanStayFit({ feel: ['noisy'] }, themes, 2)).toHaveProperty('error')
    expect(cleanStayFit({ band: 'luxury' }, themes, 2)).toHaveProperty('error')
    expect(cleanStayFit({ band: '' }, themes, 2)).toEqual({ fit: {} })
  })

  it('lower-cases and checks the together key', () => {
    expect(cleanStayFit({ together: ' Senchi-Retreat ' }, themes, 2)).toEqual({ fit: { together: 'senchi-retreat' } })
    expect(cleanStayFit({ together: 'senchi retreat' }, themes, 2)).toHaveProperty('error')
    expect(cleanStayFit({ together: '-senchi' }, themes, 2)).toHaveProperty('error')
    expect(cleanStayFit({ together: 'a'.repeat(41) }, themes, 2)).toHaveProperty('error')
    expect(cleanStayFit({ together: 'a'.repeat(40) }, themes, 2)).toEqual({ fit: { together: 'a'.repeat(40) } })
  })

  it('keeps Best for only when fewer than it sleeps', () => {
    expect(cleanStayFit({ comfortableFor: 1 }, themes, 2)).toEqual({ fit: { comfortableFor: 1 } })
    expect(cleanStayFit({ comfortableFor: 2 }, themes, 2)).toEqual({ fit: {} })
    expect(cleanStayFit({ comfortableFor: 3 }, themes, 2)).toEqual({ error: 'Best for can\'t be more than it sleeps (2)' })
    expect(cleanStayFit({ comfortableFor: 1 }, themes, null)).toEqual({ fit: {} })
    expect(cleanStayFit({ comfortableFor: 0 }, themes, 2)).toHaveProperty('error')
  })
})
