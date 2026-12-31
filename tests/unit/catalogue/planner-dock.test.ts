/**
 * Where the chat's newest line lands (#826): between the pass, which sticks
 * under the header, and the dock, on any screen and whatever the dock holds.
 */
import { describe, expect, it } from 'vitest'
import { chatPlace } from '../../../layers/catalogue/app/composables/usePlannerDock'

/** Where things sit on the screen once the page has scrolled to `y` and the pass has slid up by `up` */
function onScreen(m: Parameters<typeof chatPlace>[0]) {
  const { up, y } = chatPlace(m)
  return { up, passEnds: m.header + m.pass - up, top: m.top - y, bottom: m.bottom - y, end: m.end - y, dockTop: m.view - m.dock }
}
const line = (top: number, height: number, tiles: number) => ({ top, bottom: top + height, end: top + height + tiles })

describe('chatPlace', () => {
  it('a tall phone with a short dock: the pass stays whole', () => {
    const s = onScreen({ view: 1000, header: 56, pass: 294, dock: 179, ...line(700, 43, 198) })
    expect(s.up).toBe(0)
    expect(s.top).toBeGreaterThanOrEqual(s.passEnds)
    expect(s.end).toBeLessThanOrEqual(s.dockTop)
  })
  it('the dock grown to 376 px (#826): the pass gives way and the line and its tiles show whole', () => {
    const s = onScreen({ view: 844, header: 56, pass: 334, dock: 376, ...line(900, 43, 100) })
    expect(s.up).toBeGreaterThan(0)
    expect(s.top).toBeGreaterThanOrEqual(s.passEnds)
    expect(s.end).toBeLessThanOrEqual(s.dockTop)
  })
  it('more tiles than fit: the line shows whole and the tiles run on under the dock, a scroll away', () => {
    const s = onScreen({ view: 664, header: 56, pass: 334, dock: 376, ...line(900, 64, 300) })
    expect(s.top).toBeGreaterThanOrEqual(s.passEnds)
    expect(s.bottom).toBeLessThanOrEqual(s.dockTop)
    expect(s.end).toBeGreaterThan(s.dockTop)
  })
  it('a line taller than the room: its last words show', () => {
    const s = onScreen({ view: 664, header: 56, pass: 334, dock: 376, ...line(900, 400, 0) })
    expect(s.bottom).toBeLessThanOrEqual(s.dockTop)
    expect(s.dockTop - s.bottom).toBeLessThan(20)
  })
  it('never scrolls above the page', () => {
    expect(chatPlace({ view: 1200, header: 56, pass: 294, dock: 179, ...line(380, 43, 100) }).y).toBeGreaterThanOrEqual(0)
  })
})
