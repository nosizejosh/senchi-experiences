import { traceContext } from '../../layers/activity/server/utils/traceContext'
import { leftOutOfLog, maskPath } from '../utils/keyedPaths'

export default defineEventHandler(async (event) => {
  const start = performance.now()
  // The id its events carry, so a line here and System → Activity find each other (#1036)
  const { requestId } = traceContext()

  const { req, res } = event.node
  await res.on('finish', () => {
    const duration = Math.round(performance.now() - start)
    const statusCode = res.statusCode
    const method = req.method
    // Path only: query strings can carry emails or references (D27)
    const url = (req.url || '').split('?')[0]
    if (leftOutOfLog(String(url), statusCode)) return

    const timestamp = new Date().toLocaleString('en-US', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    })
    // Access Log. An address that holds a key is written without it (server/utils/keyedPaths.ts, #1383)
    console.log(`[${timestamp}] ${method} ${maskPath(String(url))} ${statusCode} - ${duration}ms${requestId ? ` ${requestId}` : ''}`)
  })
})
