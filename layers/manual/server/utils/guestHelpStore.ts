import { guestHelp, type HelpTopic } from '../lib/guestHelp'

let cache: HelpTopic[] | null = null

/** Guest help (#334, D183): the manual's guest pages, read once per server start (they're part of the build) */
export async function loadGuestHelp(): Promise<HelpTopic[]> {
  if (cache && !import.meta.dev) return cache
  const store = useStorage('assets:manual')
  const keys = (await store.getKeys()).filter(k => k.endsWith('.md')).sort()
  const files = await Promise.all(keys.map(async file => ({ file, md: String(await store.getItem(file) ?? '') })))
  cache = guestHelp(files)
  return cache
}

/** Every question's page, for the sitemap and llms.txt */
export async function guestHelpLinks() {
  return (await loadGuestHelp()).flatMap(t => t.questions.map(q => ({ slug: q.slug, question: q.question, topic: t.title, answer: q.answer })))
}
