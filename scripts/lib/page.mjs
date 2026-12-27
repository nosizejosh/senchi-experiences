/**
 * Waits for a page in a browser check (#962, #1032): for what the next line reads, never for a time.
 * Each gives up quietly at its ceiling, so the line after it fails with what was there.
 */

/** Until `test(arg)` holds in the page. Not async: Playwright takes its promise for a yes (#980) */
export const until = (page, test, arg = null, ceilingMs = 8000) => page.waitForFunction(test, arg, { timeout: ceilingMs }).catch(() => {})

/** Until a slide-up sheet has gone, its closing movement included */
export const sheetGone = page => until(page, () => !document.querySelector('dialog.slide-sheet'))

/** Until the page's own code runs: before that a tap or a key does nothing */
export const awake = page => until(page, () => !!document.querySelector('#__nuxt')?.__vue_app__)

/** Until nothing has moved for a tenth of a second: transitions and animations over, those that never end left out */
export const atRest = (page, ceilingMs = 8000) => page.evaluate(ms => new Promise((done) => {
  const end = performance.now() + ms
  let since = performance.now()
  const look = (now) => {
    if (document.getAnimations().some(a => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime))) since = now
    if (now - since >= 100 || now > end) done()
    else requestAnimationFrame(look)
  }
  requestAnimationFrame(look)
}), ceilingMs)
