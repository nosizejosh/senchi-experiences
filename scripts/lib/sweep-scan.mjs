/**
 * The squeezed-or-clipped scan of scripts/ui-sweep.mjs (#437, D137), in its own
 * file so a test can run it in a real browser on a fixture. It runs inside the
 * page, so it uses nothing from outside itself.
 */
export function scanSqueezedClipped() {
  const main = document.querySelector('main') || document.body
  // Screen-reader-only text (Nuxt's route announcer, `sr-only`, live regions) is sized to nothing on purpose (#505)
  const visuallyHidden = (el) => {
    if (el.closest('#nuxt-route-announcer,[aria-live],.sr-only,.visually-hidden')) return true
    const cs = getComputedStyle(el)
    const b = el.getBoundingClientRect()
    return cs.position === 'absolute' && b.width <= 2 && b.height <= 2
  }
  const hiddenAway = el => !!el.closest('[aria-hidden=true],[hidden],[inert],[role=dialog],details:not([open])')
  const label = el => `<${el.tagName.toLowerCase()}${typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.') : ''}> "${(el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 30)}"`
  const found = { squeezed: [], clipped: [] }
  for (const el of main.querySelectorAll('*')) {
    const cs = getComputedStyle(el)
    if (cs.display === 'none' || cs.display === 'contents' || cs.visibility === 'hidden' || hiddenAway(el) || visuallyHidden(el)) continue
    if (!(el.textContent || '').trim()) continue
    const h = el.getBoundingClientRect().height
    if (h < 4 && el.scrollHeight >= 12) found.squeezed.push(el)
    else if (/^(hidden|clip)$/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 2 && el.clientHeight >= 4 && cs.webkitLineClamp === 'none') found.clipped.push(el)
  }
  const outer = list => list.filter(el => !list.some(o => o !== el && o.contains(el))).map(label)
  return { squeezed: outer(found.squeezed), clipped: outer(found.clipped) }
}

/**
 * The open sheet's title against its close button (#1284): Nuxt UI lays the button over the header. The title is
 * given a long one first, so a sheet with a short fixed title is measured as one named from data would be.
 * Null when they are clear of each other, else why not. Runs inside the page, as above.
 */
export function scanSheetTitle() {
  const header = [...document.querySelectorAll('[role=dialog] [data-slot=header]')].at(-1)
  const title = header?.querySelector('[data-slot=title]')
  const close = header?.querySelector('[data-slot=close], button[aria-label=Close]')
  if (!title || !close) return 'no sheet with a title and a close button to measure'
  // Short words, so every wrapped line reaches the header's edge: a sentence could happen to break short of the button and pass
  title.textContent = 'i '.repeat(200)
  const button = close.getBoundingClientRect()
  const words = document.createRange()
  words.selectNodeContents(title)
  const under = [...words.getClientRects()].filter(r => r.right > button.left + 1 && r.left < button.right - 1 && r.bottom > button.top + 1 && r.top < button.bottom - 1)
  return under.length ? `the title runs under the close button (title to ${Math.round(Math.max(...under.map(r => r.right)))}px, button from ${Math.round(button.left)}px)` : null
}

/**
 * How far down the lowest thing in the page reaches that no scrolling can bring up,
 * with the window's height and the tab's title. Runs in the page.
 */
export function scanBottom() {
  const main = document.querySelector('main') || document.body
  let maxBottom = 0
  const scrollableLeft = (el) => {
    for (let a = el.parentElement; a; a = a.parentElement) {
      const o = getComputedStyle(a).overflowY
      if ((o === 'auto' || o === 'scroll') && a.scrollHeight > a.clientHeight + 1 && a.scrollTop + a.clientHeight < a.scrollHeight - 1) return true
    }
    return false
  }
  for (const el of main.querySelectorAll('*')) {
    // A closed section's content has a box in Chrome, but nothing is on screen to scroll to
    if (el.closest('details:not([open]) > :not(summary)')) continue
    const b = el.getBoundingClientRect()
    if (b.width > 0 && b.height > 0 && getComputedStyle(el).visibility !== 'hidden' && !el.closest('[role=dialog]')) {
      if (b.bottom > innerHeight + 2 && scrollableLeft(el)) continue // still reachable by scrolling that container
      maxBottom = Math.max(maxBottom, b.bottom)
    }
  }
  return { maxBottom: Math.round(maxBottom), vh: innerHeight, title: document.title }
}
