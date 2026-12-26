import { POCKET_KEY, POCKET_TO, readPocket, type Pocket } from '../../shared/utils/keepOnPhone'

/**
 * What the app on this phone opens on (#980, D387): the plan or the booking
 * the guest put on the home screen, kept in localStorage and read by
 * public/open.js before anything else loads. It never leaves the phone.
 */
export function usePocket() {
  function read(): Pocket | null {
    try {
      return readPocket(localStorage.getItem(POCKET_KEY), new Date().toISOString().slice(0, 10))
    }
    catch {
      return null
    }
  }
  function put(p: Pocket) {
    if (!POCKET_TO.test(p.to)) return
    try {
      localStorage.setItem(POCKET_KEY, JSON.stringify(p))
    }
    catch { /* storage off: the app opens on the home page */ }
  }
  function empty() {
    try {
      localStorage.removeItem(POCKET_KEY)
    }
    catch { /* nothing kept */ }
  }
  return { read, put, empty }
}
