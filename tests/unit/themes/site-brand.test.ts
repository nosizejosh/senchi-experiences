import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { brandLead, brandSignOff, brandSource, brandSubject, brandValues, calendarProgram, LABEL_MAX, siteBrand, taglineFor } from '../../../layers/themes/shared/utils/siteBrand'
import { WHATSAPP_TEMPLATES } from '../../../layers/messaging/shared/utils/templates'

/**
 * The platform's brand has one source (#870, D355). The name is a setting: a
 * later rename is two values and a redirect, never a search through the code.
 */
const root = join(__dirname, '../../..')
const HOME = 'layers/themes/shared/utils/siteBrand.ts'

describe('siteBrand()', () => {
  it('reads the settings, and trims them', () => {
    expect(siteBrand({ brandName: ' Big  Days Out ', brandShort: 'BigDays', brandUrl: 'https://big.test/', brandCampaignUrl: 'https://ad.test', brandTagline: 'All arranged', brandTaglineQuiet: ' Be  there ', sellerName: 'Seller Ltd' }))
      .toEqual({ name: 'Big Days Out', short: 'BigDays', label: 'BigDays', url: 'https://big.test', campaignUrl: 'https://ad.test', tagline: 'All arranged', quietTagline: 'Be there', seller: 'Seller Ltd' })
  })
  it('with no short form, every short place reads the full name', () => {
    const b = siteBrand({ brandName: 'Harbour' })
    expect([b.name, b.short, b.label]).toEqual(['Harbour', 'Harbour', 'Harbour'])
    expect(brandLead(b)).toBe('Harbour')
  })
  it('a long name with no short form: texts read it whole, the icon label is the first words that fit', () => {
    const b = siteBrand({ brandName: 'Weekends Away Together Company' })
    expect(b.short).toBe('Weekends Away Together Company')
    expect(b.label).toBe('Weekends')
    // One word too long for the label is cut rather than left out
    expect(siteBrand({ brandName: 'Extraordinarily' }).label).toBe('Extraordinar')
    // A short form too long for the label falls back to the name's words
    expect(siteBrand({ brandName: 'Show Me Everywhere', brandShort: 'ShowMeEverywhere' }).label).toBe('Show Me')
    for (const name of ['A', 'Exactly Twelve', 'Twelve chars', 'One Two Three Four']) expect(siteBrand({ brandName: name }).label.length).toBeLessThanOrEqual(LABEL_MAX)
  })
  it('a name of its own never borrows the default short form', () => {
    expect(siteBrand({}).short).not.toBe(siteBrand({}).name)
    expect(siteBrand({ brandName: siteBrand({}).name }).short).toBe(siteBrand({}).name)
  })
  it('the tagline, the addresses and the seller are empty until set: nothing is made up', () => {
    expect(siteBrand({})).toMatchObject({ url: '', campaignUrl: '', tagline: '', quietTagline: '', seller: '' })
  })
  it('the retired app-name settings are the name for one release, and only without the new one', () => {
    const old = brandValues({ NUXT_APP_NAME: 'Old Name' })
    expect(siteBrand(old).name).toBe('Old Name')
    expect(brandSource(old)).toBe('retired')
    const both = brandValues({ NUXT_PUBLIC_APP_NAME: 'Old Name', NUXT_PUBLIC_BRAND_NAME: 'New Name' })
    expect(siteBrand(both).name).toBe('New Name')
    expect(brandSource(both)).toBe('set')
    expect(brandSource(brandValues({}))).toBe('missing')
  })
  it('a quiet occasion has its own line, or none: never the other one (D420)', () => {
    const both = { name: 'Harbour', tagline: 'Have fun', quietTagline: 'Be there' }
    expect([taglineFor(both, 'lake-day-out'), taglineFor(both, 'funeral-weekend')]).toEqual(['Have fun', 'Be there'])
    expect(taglineFor({ tagline: 'Have fun', quietTagline: '' }, 'funeral-weekend')).toBe('')
    expect(taglineFor({ tagline: 'Have fun' }, 'funeral-weekend')).toBe('')
    expect(brandSignOff({ name: 'Harbour', tagline: 'Have fun' }, 'funeral-weekend')).toBe('Harbour')
    expect(brandSignOff(both, 'funeral-weekend')).toBe('Harbour: Be there')
    // Reads its two settings by name
    expect(siteBrand(brandValues({ NUXT_PUBLIC_BRAND_TAGLINE: 'Have fun', NUXT_PUBLIC_BRAND_TAGLINE_QUIET: 'Be there' }))).toMatchObject({ tagline: 'Have fun', quietTagline: 'Be there' })
  })
  it('signs off with the name, and its line only on good news, leads a text with the short form, and names alerts', () => {
    expect(brandSignOff({ name: 'Harbour', tagline: '' }, 'lake-day-out')).toBe('Harbour')
    expect(brandSignOff({ name: 'Harbour', tagline: 'All arranged' }, 'lake-day-out')).toBe('Harbour: All arranged')
    for (const none of [undefined, null, '']) expect(brandSignOff({ name: 'Harbour', tagline: 'All arranged' }, none)).toBe('Harbour')
    // Too long for a text: whole words, never a cut one
    expect(brandLead({ short: 'Weekends Away Together Company Limited' })).toBe('Weekends Away Together Company')
    expect(brandLead({ short: 'Weekends Away Together Companions' })).toBe('Weekends Away Together')
    expect(brandLead({ short: 'x'.repeat(60) })).toHaveLength(30)
    expect(brandSubject('A payment was refunded', { name: 'Harbour' })).toBe('Harbour: A payment was refunded')
  })
  it('no name can break a calendar file\'s line', () => {
    expect(calendarProgram({ name: 'Big//Days\r\nOut' }, 'Planner')).toBe('-//82Brands//BigDaysOut Planner//EN')
  })
})

describe('the installed app carries the brand', () => {
  afterEach(() => vi.unstubAllEnvs())
  it('the manifest\'s short name is within 12 characters, with a long name and no short form', async () => {
    vi.resetModules()
    vi.stubEnv('NUXT_PUBLIC_BRAND_NAME', 'Weekends Away Together Company')
    vi.stubEnv('NUXT_PUBLIC_BRAND_SHORT', '')
    vi.stubEnv('NUXT_PUBLIC_BRAND_TAGLINE', 'All arranged')
    const { pwaOptions } = await import('../../../pwa-options')
    expect(pwaOptions.manifest).toMatchObject({ name: 'Weekends Away Together Company', short_name: 'Weekends' })
    expect(pwaOptions.manifest.description).toMatch(/^All arranged\. Plan and book/)
  })
})

describe('the browser tab', () => {
  it('says the name once, also on a page that writes it itself (#872)', () => {
    const vue = readFileSync(join(root, 'app/app.vue'), 'utf8')
    const body = vue.match(/titleTemplate: \(title\?: string\) => \((.+)\)\n/)![1]!
    const tab = new Function('title', 'appName', `return ${body}`) as (title: string | undefined, appName: string) => string
    expect(tab('Payments · 82Brands', 'Harbour')).toBe('Payments · 82Brands · Harbour')
    expect(tab('Gift cards · Harbour', 'Harbour')).toBe('Gift cards · Harbour')
    expect(tab('Harbour cruise', 'Harbour')).toBe('Harbour cruise · Harbour')
    expect(tab(undefined, 'Harbour')).toBe('Harbour')
  })
})

describe('the name is written in one place only', () => {
  const files = execSync('git ls-files --cached --others --exclude-standard -- app layers server public scripts pwa-options.ts nuxt.config.ts i18n', { cwd: root }).toString().split('\n')
    .filter(f => /\.(vue|ts|mjs|js|json|css|htm|html|webmanifest)$/.test(f) && f !== HOME)
  it('no file but siteBrand.ts says the platform\'s name, old or new', () => {
    expect(files.length).toBeGreaterThan(500)
    const found = files.flatMap(f => [...readFileSync(join(root, f), 'utf8').matchAll(/Senchi Experiences|Show Up And Go|ShowUpGo/gi)].map(m => `${f}: ${m[0]}`))
    expect(found, 'read siteBrand() on the server or useSiteBrand() on a page (D355)').toEqual([])
  })
  it('nothing calls the platform by its first host\'s name', () => {
    const found = files.filter(f => /\.(vue|ts)$/.test(f) && /\b(Ask|Not|not|advertise) Senchi\b(?! Retreat)|\bSenchi('s staff| tried| (test )?payout)|fromName: 'Senchi'/.test(readFileSync(join(root, f), 'utf8')))
    expect(found).toEqual([])
  })
  it('nothing reads the settings around it', () => {
    const found = files.filter(f => f !== 'server/utils/runtimeConfig.ts' && f !== 'server/plugins/brand.ts')
      .filter(f => /\b(public|config|pub)\??\.(appName|brand(Name|Short|Url|CampaignUrl|Tagline|TaglineQuiet))\b|env\.NUXT_(PUBLIC_)?(APP_NAME|BRAND_\w+)/.test(readFileSync(join(root, f), 'utf8')))
    expect(found).toEqual([])
  })
  it('WhatsApp\'s templates take the name as a value, and never write it', () => {
    for (const [name, t] of Object.entries(WHATSAPP_TEMPLATES)) expect(`${t.body} ${t.examples.join(' ')}`, name).not.toMatch(/Senchi Experiences|Show Up And Go|ShowUpGo/i)
  })
})
