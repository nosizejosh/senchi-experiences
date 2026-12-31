import { getAuthSession } from '~~/server/utils/auth'
import { countAgentCall } from '../utils/agentCalls'
import { traceLook } from '../utils/looks'
import { inTraceContext, isStaffRoute, requestContext } from '../utils/traceContext'

/**
 * Each request gets an id its events share (#990). The app's handler is read
 * at each request, so wrapping it here reaches all of them. On staff's routes
 * an event whose caller didn't say who (a message sent on the way) asks the
 * session, once a request (#991). What someone looked at is written after the
 * answer has gone (#1035), and AI agents' calls are counted (#1036).
 */
export default defineNitroPlugin((nitroApp) => {
  const handler = nitroApp.h3App.handler
  nitroApp.h3App.handler = (event) => {
    let who: Promise<string | null> | undefined
    const signedIn = isStaffRoute(event.path) ? () => who ??= getAuthSession(event).then(s => s?.user?.id ?? null).catch(() => null) : undefined
    return inTraceContext(requestContext(event.path, signedIn), async () => {
      if (!signedIn) countAgentCall(event.path, event.node.req.headers['user-agent'])
      const answered = await handler(event)
      if (signedIn) void traceLook(event)
      return answered
    })
  }
})
