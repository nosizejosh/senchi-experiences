import { flushAiCounts } from '../utils/countAi'

/**
 * Writes the API and MCP calls counted in memory (#414, D153): once a minute,
 * and on shutdown, so a deploy or restart loses none. A crash loses at most a
 * minute's counts. The timer doesn't keep the process alive.
 */
export default defineNitroPlugin((nitroApp) => {
  const timer = setInterval(() => void flushAiCounts(), 60_000)
  timer.unref?.()
  nitroApp.hooks.hook('close', async () => {
    clearInterval(timer)
    await flushAiCounts()
  })
})
