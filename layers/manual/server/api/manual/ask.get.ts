import { askHelpEnv } from '../../utils/askHelpEnv'
import { askHelpStatusFor, providerName } from '../../utils/askHelpService'

/**
 * GET /api/manual/ask (#666, D269): whether Help shows "Ask how to do
 * something" to the caller: the switch, the key, their role offered and room
 * under the cap. `{ on, provider }` only (the provider's name, for the line
 * under the box, D239), never why, so the page shows the box or not.
 * Signed out: 401.
 */
export default defineEventHandler(async (event) => {
  setHeader(event, 'cache-control', 'no-store')
  const readers = await manualReaders(event)
  const on = (await askHelpStatusFor(readers, (event.context.user as { id?: string } | undefined)?.id)).on
  return on ? { on, provider: providerName(askHelpEnv().provider) } : { on }
})
