import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Tickets and passes come from one component, DsTicket (#1072). A page that
 * draws its own notch or perforation is how a card's edge ended up drawn
 * across the cutout: this fails the moment one does.
 */
const root = join(__dirname, '../../..')
const HOME = 'layers/themes/app/components/DsTicket.vue'

function styled(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const path = join(dir, name)
    if (statSync(path).isDirectory()) styled(path, out)
    else if (/\.(vue|css)$/.test(name)) out.push(path)
  }
  return out
}

/** What a file draws by hand that only DsTicket may draw */
export function handMadeTickets(source: string): string[] {
  const found: string[] = []
  // Rules that share a selector are read together: `.x::before, .x::after { … }` and `.x::before { … }`
  const rules = new Map<string, string>()
  for (const [, selectors, body] of source.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    for (const selector of selectors!.split(',').map(s => s.trim().split('\n').pop()!.trim()))
      rules.set(selector, `${rules.get(selector) ?? ''};${body!.replace(/\s+/g, ' ')}`)
  }
  for (const [selector, body] of rules) {
    // A dot that really isn't a notch says so in its rule: /* not a notch */
    if (body.includes('not a notch')) continue
    const small = /(?:width|height):\s*(?:1[2-9]|2[0-4])px/.test(body)
    const round = /border-radius:\s*(?:50%|999)/.test(body)
    const hung = /(?:top|bottom):\s*-\s*(?:[6-9]|1[0-2])px/.test(body)
    if (small && round && hung) found.push(`${selector}: a circle hung on an edge (a hand-made notch)`)
    if (round && /clip-path:\s*inset\(\s*(?:50%|0 0 50%)/.test(body)) found.push(`${selector}: a half-clipped circle (the card's edge runs across it)`)
    if (/(ticket|stub|pass|perf|\.tk\b)/i.test(selector) && /border(?:-(?:left|right|inline-start|inline-end))?:[^;]*dashed/.test(body)) found.push(`${selector}: its own perforation`)
  }
  return found
}

/**
 * A dashed left or right edge, whatever its class is called, in a file that calls itself a ticket or a
 * pass (#1074): the organiser's ticket drew its own on a class named `.body`. A dashed box all round
 * (a code, a drop area) is not a perforation.
 */
export function unnamedPerforation(file: string, source: string): boolean {
  const [markup = '', style = ''] = source.split(/<style[^>]*>/)
  const words = markup.replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '').split(/<template>/).slice(1).join('')
  const side = /border-(?:left|right|inline-start|inline-end)(?:-style)?:[^;}]*dashed/.test(style) || /\bborder-[lr](?:-\d)?\b[^"]*\bborder-dashed\b/.test(markup)
  return side && (/(ticket|pass)/i.test(file.split('/').pop()!) || /\b(?:tickets?|pass|passes)\b/i.test(words)) && !/<(?:Lazy)?DsTicket/.test(markup)
}

describe('tickets and passes', () => {
  it('the check sees the three ways a ticket is drawn by hand', () => {
    expect(handMadeTickets('.t::before, .t::after { content: ""; position: absolute; width: 16px; height: 16px; border-radius: 50%; }\n.t::before { top: -8px; clip-path: inset(50% 0 0 0); }')).toEqual([
      '.t::before: a circle hung on an edge (a hand-made notch)',
      '.t::before: a half-clipped circle (the card\'s edge runs across it)',
    ])
    expect(handMadeTickets('.pass-stub { border-left: 2px dashed currentColor; }')).toEqual(['.pass-stub: its own perforation'])
    // Small dots, big badges, other dashed boxes and a dot that says what it is are left alone
    expect(handMadeTickets('.dot { position: absolute; top: -3px; width: 6px; height: 6px; border-radius: 50%; }\n.badge { position: absolute; top: -24px; width: 48px; height: 48px; border-radius: 50%; }\n.code { border: 2px dashed currentColor; }\n.pip { /* not a notch */ position: absolute; top: -8px; width: 16px; height: 16px; border-radius: 50%; }')).toEqual([])
  })

  it('no page or component draws its own: they use DsTicket', () => {
    const problems = [join(root, 'layers'), join(root, 'app')].flatMap(dir => styled(dir))
      .map(path => relative(root, path).replaceAll('\\', '/'))
      .filter(file => file !== HOME)
      .flatMap(file => handMadeTickets(readFileSync(join(root, file), 'utf8')).map(problem => `${file} ${problem}`))
    expect(problems, 'Use <DsTicket> (docs/code/25-design-system.md)').toEqual([])
  })

  it('a side perforation under any class name is seen in a file about a ticket or a pass (#1074)', () => {
    const card = (words: string, css: string) => `<template><div class="body">${words}</div></template>\n<style scoped>\n${css}\n</style>`
    expect(unnamedPerforation('OrganiserCard.vue', card('Your ticket', '.body { border-left: 2px dashed currentColor; }'))).toBe(true)
    expect(unnamedPerforation('BoardingPass.vue', card('Row 1', '.body { border-inline-start: 2px dashed red; }'))).toBe(true)
    expect(unnamedPerforation('OrganiserCard.vue', card('Your ticket', '.code { border: 2px dashed currentColor; }'))).toBe(false)
    expect(unnamedPerforation('Timeline.vue', card('Lunch', '.body { border-left: 2px dashed currentColor; }'))).toBe(false)
    expect(unnamedPerforation('OrganiserCard.vue', '<template><DsTicket>Your ticket</DsTicket></template>\n<style>.body { border-left: 2px dashed red; }</style>')).toBe(false)
    const files = [join(root, 'layers'), join(root, 'app')].flatMap(dir => styled(dir)).filter(p => p.endsWith('.vue')).map(p => relative(root, p).replaceAll('\\', '/')).filter(f => f !== HOME)
    expect(files.filter(f => unnamedPerforation(f, readFileSync(join(root, f), 'utf8'))), 'Use <DsTicket> (docs/code/25-design-system.md)').toEqual([])
  })

  it('DsTicket cuts real holes and draws no border of its own', () => {
    const css = readFileSync(join(root, HOME), 'utf8').split('<style scoped>')[1]!
    expect(css).toMatch(/mask:\s*radial-gradient\(circle/)
    expect(css).not.toMatch(/\bborder:\s*\d/)
    expect(css).not.toMatch(/clip-path/)
  })
})
