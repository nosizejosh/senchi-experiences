import { getAuthSession } from '~~/server/utils/auth'
import { inTraceContext, isStaffRoute, requestContext } from '../utils/traceContext'

/**
 * Each request gets an id its events share (#990). The app's handler is read
 * at each request, so wrapping it here reaches all of them. On staff's routes
 * an event whose caller didn't say who (a message sent on the way) asks the
 * session, once a request (#991).
 */
export default defineNitroPlugin((nitroApp) => {
  const handler = nitroApp.h3App.handler
  nitroApp.h3App.handler = (event) => {
    let who: Promise<string | null> | undefined
    const signedIn = isStaffRoute(event.path) ? () => who ??= getAuthSession(event).then(s => s?.user?.id ?? null).catch(() => null) : undefined
    return inTraceContext(requestContext(event.path, signedIn), () => handler(event))
  }
})
