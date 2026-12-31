import { traceContext } from '../../layers/activity/server/utils/traceContext'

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

    const timestamp = new Date().toLocaleString('en-US', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    })
    // Access Log. A company's booking link is a key (#585, D256): its token never reaches the log. Nor does a partner's link to sign its agreement or open its copy (#1105)
    console.log(`[${timestamp}] ${method} ${String(url).replace(/(\/(?:c|api\/company-links|sign\/copy|sign|api\/agreement)\/)(?!copy\/)[A-Za-z0-9_.-]+/g, '$1…').replace(/(\/(?:pin|gate|private)\/)[\w.-]{20,}/g, '$1…')} ${statusCode} - ${duration}ms${requestId ? ` ${requestId}` : ''}`)
  })
})
