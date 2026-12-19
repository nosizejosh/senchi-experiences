import { ensureTestPlansLoaded } from '../utils/testPlanFiles'

/**
 * Load docs/test-plans into the Test Lab when the server starts (#484, D156),
 * in the background: the plans are part of the build, so a deploy that
 * changes a test brings it to /lab without anyone pasting anything.
 */
export default defineNitroPlugin(() => {
  if (import.meta.prerender) return
  setTimeout(() => { void ensureTestPlansLoaded() }, 2000)
})
