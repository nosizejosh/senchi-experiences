import { inTraceContext, requestContext } from '../utils/traceContext'

/** Each request gets an id its events share (#990). The app's handler is read at each request, so wrapping it here reaches all of them */
export default defineNitroPlugin((nitroApp) => {
  const handler = nitroApp.h3App.handler
  nitroApp.h3App.handler = event => inTraceContext(requestContext(event.path), () => handler(event))
})
