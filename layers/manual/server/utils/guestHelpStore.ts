import { rulesNow } from '~~/server/utils/ruleSettings'
import { guestHelp, setHelpFacts, type HelpTopic } from '../lib/guestHelp'
import { LAUNCH_TERMS_RULES, launchTermsOf } from '../../../booking/shared/utils/termsFeesRules'

let cache: HelpTopic[] | null = null
let builtWith = ''

/** The facts help fills in from settings (#659): the launch terms now, and their key */
export async function refreshHelpFacts(): Promise<string> {
  return setHelpFacts({ launchTerms: launchTermsOf(await rulesNow(LAUNCH_TERMS_RULES)) })
}

/** Guest help (#334, D183): the manual's guest pages, read once per server start (they're part of the build), and again when a fact they say changes */
export async function loadGuestHelp(): Promise<HelpTopic[]> {
  const key = await refreshHelpFacts()
  if (key !== builtWith) cache = null
  if (cache && !import.meta.dev) return cache
  builtWith = key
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
