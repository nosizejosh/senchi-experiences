/**
 * What's on the test site but in no release yet (D93, D379, #799): one file
 * per pull request in docs/unreleased/, folded into one `## Unreleased`
 * section. The app's What's new, the Test Lab's "what changed", the unit tests
 * and `scripts/fold-unreleased.mjs` all read it through here, so they agree.
 * Pure, and with no imports, so the script can load it as it is.
 *
 * An entry holds groups and nothing above them, written as in releases.md:
 *
 *   **Your profile** <!-- for: tester, host, partner -->
 *   - Change the email you sign in with (#711).
 *
 *   **Retest** <!-- for: tester -->
 *   - [Senchi test plan: back office](test-plans/back-office.md): R (R4 new)
 */

export interface UnreleasedEntry { file: string, md: string }

/** `<issue>-<short-title>.md`, lower case; the folder's README is never one */
export const UNRELEASED_ENTRY = /^\d+-[a-z0-9][a-z0-9-]*\.md$/

const GROUP = /^\*\*(.+?)\*\*\s*(<!--.*?-->)?\s*$/
const isRetest = (label: string) => /^retest$/i.test(label)
interface Group { label: string, tag: string, lines: string[] }

/** The groups of a file, in order; what stands before the first one is left out */
function groupsOf(md: string): Group[] {
  const out: Group[] = []
  for (const line of md.replace(/\r\n?/g, '\n').split('\n')) {
    const m = line.match(GROUP)
    if (m) out.push({ label: m[1]!.trim(), tag: m[2] ?? '', lines: [] })
    else out.at(-1)?.lines.push(line)
  }
  return out.map(g => ({ ...g, lines: g.lines.join('\n').trim().split('\n') })).filter(g => g.lines.some(l => l))
}

/** One line per plan: its sections from every entry, in the order they came */
function retestLines(lines: string[]) {
  const plans = new Map<string, string[]>()
  for (const line of lines) {
    // `- [Senchi test plan: payouts](test-plans/payouts.md): A, F (new)`; a line that isn't one stays as it is
    const m = line.match(/^\s*[-*]\s*(\[[^\]]+\]\([^)]+\)):\s*(.+?)\s*$/)
    const key = m?.[1] ?? line
    const said = plans.get(key) ?? []
    if (m && !said.includes(m[2]!)) said.push(m[2]!)
    plans.set(key, said)
  }
  return [...plans].map(([plan, sections]) => sections.length ? `- ${plan}: ${sections.join('; ')}` : plan)
}

/**
 * The section, `## Unreleased` first. `kept` is docs/unreleased.md, where
 * entries went before D379: its groups come first, until a release empties it.
 * Entries follow by issue number. Two with the same label and readers become
 * one group, and every Retest one list, last, for testers.
 */
export function foldUnreleased(kept: string, entries: UnreleasedEntry[]): string {
  const old = kept.replace(/\r\n?/g, '\n').split(/^## Unreleased[^\S\n]*$/m)[1]?.split(/^## /m)[0] ?? ''
  const sorted = entries.filter(e => UNRELEASED_ENTRY.test(e.file)).sort((a, b) => Number.parseInt(a.file) - Number.parseInt(b.file) || a.file.localeCompare(b.file))
  const all = [old, ...sorted.map(e => e.md)].flatMap(groupsOf)
  const groups: Group[] = []
  for (const g of all.filter(g => !isRetest(g.label))) {
    const same = groups.find(x => x.label === g.label && x.tag === g.tag)
    if (same) same.lines.push(...g.lines)
    else groups.push({ ...g, lines: [...g.lines] })
  }
  const retest = retestLines(all.filter(g => isRetest(g.label)).flatMap(g => g.lines))
  if (retest.length) groups.push({ label: 'Retest', tag: '<!-- for: tester -->', lines: retest })
  return ['## Unreleased', ...groups.map(g => [`**${g.label}**${g.tag ? ` ${g.tag}` : ''}`, ...g.lines].join('\n'))].join('\n\n') + '\n'
}

/** The same from the server's copy of docs/ (Nitro's `assets:docs`) */
export async function unreleasedNotes(docs: { getKeys: () => Promise<string[]>, getItem: (key: string) => Promise<unknown> }): Promise<string> {
  const keys = (await docs.getKeys()).filter(k => k.startsWith('unreleased:'))
  const entries = await Promise.all(keys.map(async k => ({ file: k.slice('unreleased:'.length), md: String(await docs.getItem(k) ?? '') })))
  return foldUnreleased(String(await docs.getItem('unreleased.md') ?? ''), entries)
}
