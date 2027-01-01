/**
 * What a test plan or What's new says to tap is in the app (#1061). "Tap **Send their booking**"
 * went past the unit tests, the docs guard and two reviewers; the button is **Email their booking**,
 * and only walking the test found it.
 *
 * A name is found when the app's code, seeds or Help has those words, or a label with a value in it
 * that fits them (`Remind ${name}`, "Pay GH₵…"). The few that are put together in a way this can't
 * read are in KNOWN, each with why; the list only gets shorter.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(__dirname, '../../..')
function walk(dir: string, re: RegExp, out: string[] = []): string[] {
  for (const name of readdirSync(join(root, dir))) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const path = `${dir}/${name}`
    if (statSync(join(root, path)).isDirectory()) walk(path, re, out)
    else if (re.test(name)) out.push(path)
  }
  return out
}
const read = (f: string) => readFileSync(join(root, f), 'utf8')
const tidy = (s: string) => s.replaceAll('&amp;', '&').replaceAll('\\\'', '\'').replaceAll('’', '\'').replace(/\s+/g, ' ')

const KNOWN: Record<string, string> = {
  'Someone wants to join your table': 'the page counts who is waiting first',
  'F1, the big flat and F3, a flat for two': 'two rooms\' own names, joined',
  'Make it a trip': 'the Stays door\'s old button: the plan\'s "Changes to earlier tests" sends testers to the stay\'s page',
  'Next: The long view': '"Next: " and the place\'s name',
  'Undo driver is here': '"Undo " and what was tapped',
  'Show Sensors': 'Chrome\'s own',
  'Fetch URL': 'Google\'s own'
}

export interface Named { file: string, name: string }

/** The bold names after "tap", "open", "choose" and the like; not in a retired test, or a section for something not built yet */
export function namedIn(file: string, text: string): Named[] {
  const parts = text.split(/^(?=##+ )/m).filter(p => !/· retired\s*$/m.test(p.split('\n')[0]!))
  let waiting = false
  const live = parts.filter((p) => {
    if (/^## /.test(p)) waiting = /not run until/.test(p.split('\n')[0]!)
    return !waiting
  })
  return [...live.join('').replace(/\s+/g, ' ').matchAll(/\b(?:tap|press|click|choose|tick|untick|open)s?\s+\*\*([^*]{2,80})\*\*/gi)]
    .flatMap(m => tidy(m[1]!).split(/\s*→\s*/)).map(n => n.replace(/[.,:;]$/, '').trim())
    .filter(n => n && !n.startsWith('/')).map(name => ({ file, name }))
}

/** Says whether a name is in this code */
export function finder(code: string) {
  const all = tidy(code)
  const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const labels = [...all.matchAll(/[`>]([^`<>]{0,160}?(?:\$\{[^`]*?\}|\{\{[^}]*\}\})[^`<>]{0,160}?)[`<]/g)]
    .map(m => m[1]!.trim().split(/\$\{(?:[^{}]|\{[^{}]*\})*\}|\{\{.*?\}\}/))
    // One with few letters of its own fits almost anything: "Send ${what}" let "Send their booking" through
    .filter(fixed => fixed.join('').replace(/[^a-z]/gi, '').length >= 6)
    .map(fixed => new RegExp(`^${fixed.map(literal).join('.{1,60}')}$`))
  return (name: string) => {
    if (all.includes(name) || labels.some(l => l.test(name))) return true
    // An amount, a count or a <placeholder> in the plan: every word around it is in the app
    const around = name.split(/GH₵[\d,.…]*|<[^>]+>|…|\b\d[\d,]*\b/)
    return around.length > 1 && around.map(p => p.trim()).filter(p => p.length > 1).every(p => all.includes(p))
  }
}

const app = [...walk('app', /\.(vue|ts)$/), ...walk('layers', /\.(vue|ts|json)$/), ...walk('i18n', /\.json$/), ...walk('server', /\.ts$/), ...walk('seeds', /\.json$/), ...walk('docs/manual', /\.md$/)]
const inApp = finder(app.map(read).join('\n'))
const named = [...walk('docs/test-plans', /\.md$/), ...walk('docs/unreleased', /\.md$/)].filter(f => !f.endsWith('README.md')).flatMap(f => namedIn(relative('docs', f), read(f)))

describe('names the test plans say to tap (#1061)', () => {
  it('reads them, and leaves out retired tests and sections for later', () => {
    const plan = '## A. Now\n### A1. One · 2 min · guest\nTap **Send it** then open **Bookings → Pay**.\n### A2. Old · retired\nTap **Gone**.\n## F. Story: not run until the story exists\n### F1. Later · 2 min · guest\nTap **Our story**.\n## G. Now\n### G1. Two · 1 min · guest\nChoose **Yes**.'
    expect(namedIn('x.md', plan).map(n => n.name)).toEqual(['Send it', 'Bookings', 'Pay', 'Yes'])
  })
  it('finds a label with a value in it, and not one that isn\'t there', () => {
    const has = finder('<UButton :label="`Send ${what}`" /><UButton :label="`Remind ${p.name}`" /> <button>Pay {{ money(x) }}</button> <b>Email the guest</b>')
    expect(['Remind Kwame', 'Pay GH₵411', 'Email the guest'].map(has)).toEqual([true, true, true])
    expect(['Send their booking', 'Nudge Kwame', 'Email them'].map(has)).toEqual([false, false, false])
  })
  it('every one is in the app', () => {
    expect(named.length).toBeGreaterThan(700)
    const missing = named.filter(n => !(n.name in KNOWN) && !inApp(n.name))
    expect(missing, 'a name after "tap", "open" or "choose" that no page has: use the button\'s own words').toEqual([])
  }, 60_000) // it reads every page for every name: on a busy machine the usual five seconds run out
  it('what is known is still needed: take a line out once the app has the words', () => {
    expect(Object.keys(KNOWN).filter(k => !named.some(n => n.name === k) || inApp(k))).toEqual([])
  })
})
