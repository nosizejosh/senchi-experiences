import { normaliseAddress } from './outbox'

/** The team's own numbers for alerts (#715, D339): NUXT_ATTENTION_PHONES, comma separated; none by default, so alerts go by email alone. Never in code (D42) */
export function attentionPhones (env: Record<string, string | undefined> = process.env): string[] {
  return [...new Set(String(env.NUXT_ATTENTION_PHONES || '').split(',').map(normaliseAddress).filter(p => p.startsWith('+')))].slice(0, 5)
}
