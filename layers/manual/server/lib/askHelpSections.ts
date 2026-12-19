/**
 * What Ask Help sends with a question (#666, D269): the best search matches
 * among the sections this reader may read (D92), within the limits. A page
 * or a section hidden from them never comes back from `readableBlocks()`, so
 * it can't be sent. Pure; unit-tested in tests/unit/manual/ask-help.test.ts.
 */
import { ASK_HELP_LIMITS, type AskHelpSection } from '../../shared/utils/askHelp'
import type { Audience, ManualPage } from './manualDoc'
import { readableBlocks, searchBlocks } from './manualSearch'

export function askHelpSections(pages: ManualPage[], readers: Set<Audience>, question: string): AskHelpSection[] {
  const blocks = readableBlocks(pages, readers)
  const out: AskHelpSection[] = []
  let total = 0
  for (const r of searchBlocks(blocks, question, { limit: ASK_HELP_LIMITS.sections })) {
    const b = blocks.find(x => x.slug === r.slug && x.anchor === r.anchor)!
    const text = b.text.slice(0, ASK_HELP_LIMITS.sectionChars)
    if (total + text.length > ASK_HELP_LIMITS.totalChars) break
    total += text.length
    out.push({ n: out.length + 1, slug: b.slug, anchor: b.anchor, page: b.page, heading: b.heading, text })
  }
  return out
}
