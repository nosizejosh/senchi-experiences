/**
 * Two mistakes a look at the screen caught and no check did (#764):
 * checkboxes sharing one field's id, and writing into what useFetch returned.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { parse as parseTemplate } from '@vue/compiler-dom'
import { parse } from '@vue/compiler-sfc'
import { describe, expect, it } from 'vitest'

const ROOT = process.cwd()
const vueFiles = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  if (e.name === 'node_modules' || e.name.startsWith('.')) return []
  const path = join(dir, e.name)
  return e.isDirectory() ? vueFiles(path) : e.name.endsWith('.vue') ? [path] : []
})
const FILES = ['app', 'layers'].flatMap(d => vueFiles(join(ROOT, d)))

interface Node { type: number, tag?: string, props?: { type: number, name: string }[], children?: Node[], loc: { start: { line: number } } }

/** Lines where a repeated UCheckbox sits in one UFormField: every box takes the field's id, so each label ticks the first */
function checkboxesSharingAField(source: string): number[] {
  const template = parse(source).descriptor.template?.content
  if (!template) return []
  const found: number[] = []
  const walk = (node: Node, inField: boolean, repeated: boolean) => {
    const element = node.type === 1
    const inside = inField || (element && node.tag === 'UFormField')
    // Only a loop inside the field shares its id: a field inside a loop is one field each
    const loops = element && !!node.props?.some(p => p.type === 7 && p.name === 'for')
    const again = node.tag === 'UFormField' ? false : repeated || (inField && loops)
    if (inside && again && node.tag === 'UCheckbox') found.push(node.loc.start.line)
    for (const child of node.children ?? []) walk(child, inside, again)
  }
  walk(parseTemplate(template) as unknown as Node, false, false)
  return found
}

/**
 * Lines with a number box that would change an amount as it is left (#1069):
 * UInputNumber rounds what is typed to its step (1 when none is given), so an
 * amount, a rate or anything with a step of its own says `:step-snapping="false"`.
 * A count (guests, days) has neither, and stays whole; a percent kept whole
 * says "whole" beside it.
 */
function roundsWhatIsTyped(source: string): number[] {
  const template = parse(source).descriptor.template?.content
  if (!template) return []
  const found: number[] = []
  const walk = (node: Node, field: string, words = '') => {
    const text = (tag: string, names: RegExp) => node.type === 1 && node.tag === tag ? (node.props ?? []).map(p => (p as unknown as { loc: { source: string } }).loc.source).filter(p => names.test(p)) : []
    const label = node.type === 1 && node.tag === 'UFormField' ? text('UFormField', /^:?label=/).join() : field
    const said = node.type === 1 && node.tag === 'UFormField' ? text('UFormField', /./).join() : words
    if (node.type === 1 && node.tag === 'UInputNumber') {
      const props = text('UInputNumber', /./)
      const amount = /GH₵/.test(label) || props.some(p => /^:?placeholder=.*GH₵/.test(p) || /^v-model=.*(cedis|amount|price|rate)\b/i.test(p))
      // A whole percent is rounded too, so its words say so
      const percent = /%/.test(label) && !/whole/i.test(said)
      if ((amount || percent || props.some(p => /^:?step=/.test(p))) && !props.includes(':step-snapping="false"')) found.push(node.loc.start.line)
    }
    for (const child of node.children ?? []) walk(child, label, said)
  }
  walk(parseTemplate(template) as unknown as Node, '')
  return found
}

/** Names holding what useFetch or useAsyncData returned: a shallow ref, so writing into its value redraws nothing */
function writesIntoFetched(source: string): string[] {
  const names = new Set<string>()
  for (const m of source.matchAll(/const\s*\{([^}]*)\}\s*=\s*(?:await\s+)?use(?:Lazy)?(?:Fetch|AsyncData)\b/g)) {
    const data = m[1]!.split(',').map(s => s.trim()).find(s => /^data\b/.test(s))
    if (data) names.add(data.split(':')[1]?.trim() ?? 'data')
  }
  for (const m of source.matchAll(/const\s+(\w+)\s*=\s*(?:await\s+)?use(?:Lazy)?(?:Fetch|AsyncData)\b/g)) names.add(`${m[1]}.data`)
  return [...names].filter(name => new RegExp(`Object\\.assign\\(\\s*${name.replace('.', '\\.')}\\.value\\b`).test(source))
}

/** Lines with a number box that rounds what is typed to its step, whatever it holds */
function snapping(source: string): number[] {
  const template = parse(source).descriptor.template?.content
  if (!template) return []
  const found: number[] = []
  const walk = (node: Node) => {
    if (node.type === 1 && node.tag === 'UInputNumber' && !(node.props ?? []).some(p => (p as unknown as { loc: { source: string } }).loc.source === ':step-snapping="false"')) found.push(node.loc.start.line)
    for (const child of node.children ?? []) walk(child)
  }
  walk(parseTemplate(template) as unknown as Node)
  return found
}

/**
 * Boxes left to round 12.5 to 13 without a word (#1214): each holds a whole
 * count. How many per file, and what they count. The numbers only go down;
 * a new box says `:step-snapping="false"`, so the server's refusal is seen,
 * or raises its file's number here with what it counts.
 */
const WHOLE: Record<string, [number, string]> = {
  'layers/booking/app/components/AdminFoundingGuests.vue': [1, 'how many codes to make'],
  'layers/booking/app/components/BookingTestCard.vue': [2, 'guests, nights'],
  'layers/booking/app/pages/admin/[tenant_slug]/system/gift-cards.vue': [11, 'months, days, weeks and how many times'],
  'layers/booking/app/pages/admin/[tenant_slug]/system/split-payment.vue': [1, 'hours and minutes; the smallest share has its own box'],
  'layers/catalogue/app/components/PartnerAnswerHours.vue': [1, 'hours'],
  'layers/catalogue/app/pages/admin/[tenant_slug]/cars/[id].vue': [3, 'seats, bags and children\'s seats'],
  'layers/catalogue/app/pages/admin/[tenant_slug]/cars/trips.vue': [1, 'hours a car waits'],
  'layers/catalogue/app/pages/admin/[tenant_slug]/catalogue/partners/[id].vue': [2, 'days'],
  'layers/catalogue/app/pages/admin/[tenant_slug]/catalogue/products/[id].vue': [17, 'nights, days, hours, minutes, km/h, guests, places, bags and seats'],
  'layers/catalogue/app/pages/admin/[tenant_slug]/partner/experiences/[id].vue': [4, 'hours, guests, places'],
  'layers/catalogue/app/pages/admin/[tenant_slug]/system/suggestions.vue': [3, 'points, nights, people'],
  'layers/field/app/components/VerifyProduct.vue': [3, 'guests and groups'],
  'layers/rules/app/components/RiskPaperSheet.vue': [1, 'months'],
  'layers/trails/app/pages/admin/[tenant_slug]/system/hunts/index.vue': [1, 'teams'],
  'layers/trails/app/pages/admin/[tenant_slug]/system/hunts/tickets.vue': [2, 'players']
}

describe('traps in pages (#764)', () => {
  it('a number box that rounds what is typed is listed with what it counts (#1214)', () => {
    expect(snapping('<template><UInputNumber v-model="a" />\n<UInputNumber v-model="b" :step-snapping="false" /></template>')).toEqual([1])
    const found = Object.fromEntries(FILES.map(f => [relative(ROOT, f).replaceAll('\\', '/'), snapping(readFileSync(f, 'utf8')).length] as const).filter(([, n]) => n))
    const listed = Object.fromEntries(Object.entries(WHOLE).map(([f, [n]]) => [f, n]))
    expect(found, 'a new box: add :step-snapping="false", or list it in WHOLE with what it counts. A box gone: lower its number').toEqual(listed)
  })

  it('the checkbox finder finds a repeated box in one field, and leaves the right shapes alone', () => {
    const sfc = (t: string) => `<template>${t}</template>`
    expect(checkboxesSharingAField(sfc('<UFormField><UCheckbox v-for="d in days" :key="d" /></UFormField>'))).toHaveLength(1)
    expect(checkboxesSharingAField(sfc('<UFormField><label v-for="d in days" :key="d"><UCheckbox /></label></UFormField>'))).toHaveLength(1)
    expect(checkboxesSharingAField(sfc('<UFormField v-for="d in days" :key="d"><UCheckbox /></UFormField>'))).toEqual([])
    expect(checkboxesSharingAField(sfc('<div><UCheckbox v-for="d in days" :key="d" /></div>'))).toEqual([])
  })

  it('no repeated checkbox shares one field', () => {
    const bad = FILES.flatMap(f => checkboxesSharingAField(readFileSync(f, 'utf8')).map(line => `${relative(ROOT, f)}: template line ${line}: use a fieldset with a legend, not one UFormField`))
    expect(bad).toEqual([])
  })

  it('the fetched-data finder finds a write into it, and leaves a form alone', () => {
    expect(writesIntoFetched('const { data } = await useFetch(url)\nObject.assign(data.value, x)')).toEqual(['data'])
    expect(writesIntoFetched('const { data: one, refresh } = useLazyFetch(url)\nObject.assign(one.value!, x)')).toEqual(['one'])
    expect(writesIntoFetched('const list = await useAsyncData(key, load)\nObject.assign(list.data.value, x)')).toEqual(['list.data'])
    expect(writesIntoFetched('const { data } = await useFetch(url)\nObject.assign(form, data.value)')).toEqual([])
  })

  it('no page writes into what useFetch returned', () => {
    const bad = FILES.flatMap(f => writesIntoFetched(readFileSync(f, 'utf8')).map(name => `${relative(ROOT, f)}: Object.assign(${name}.value, …) redraws nothing: give ${name}.value a new object`))
    expect(bad).toEqual([])
  })

  it('a number box keeps the amount typed, never the nearest step (#1069)', () => {
    const box = (props: string, label = '') => roundsWhatIsTyped(`<template><UFormField label="${label}"><UInputNumber ${props} /></UFormField></template>`)
    expect(box('v-model="n" :min="0" :step="10"')).toEqual([1])
    expect(box('v-model="n" :min="0"', 'Smallest (GH₵)')).toEqual([1])
    expect(box('v-model="lightCedis" :min="0"')).toEqual([1])
    expect(box('v-model="n" :min="0" :step="10" :step-snapping="false"', 'Smallest (GH₵)')).toEqual([])
    expect(box('v-model="n" :min="0"', 'Commission (%)')).toEqual([1])
    expect(box('v-model="n" :min="0"', 'Commission (whole %)')).toEqual([])
    expect(box('v-model="form.guests" :min="1"', 'Guests')).toEqual([])
    expect(FILES.flatMap(f => roundsWhatIsTyped(readFileSync(f, 'utf8')).map(line => `${relative(ROOT, f)} template line ${line}`))).toEqual([])
  })
})
