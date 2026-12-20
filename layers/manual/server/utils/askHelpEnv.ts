import { conciergeEnv } from '../../../concierge/server/utils/conciergeEnv'

/**
 * Ask Help's switch and model (#666, D269): its own switch,
 * `NUXT_HELP_ASK_ENABLED=true`, and the concierge's key, provider, model and
 * stand-in (D250), read when asked so a Railway change needs no rebuild. Off
 * without the switch or without the key. Unit-tested.
 */
export function askHelpEnv(env: Record<string, string | undefined> = process.env) {
  const c = conciergeEnv(env)
  return { enabled: env.NUXT_HELP_ASK_ENABLED === 'true', keySet: c.keySet, key: c.key, provider: c.provider, model: c.model, baseUrl: c.baseUrl }
}
