/** When each private gate this phone keeps must go (#1307, D484). Small: every page looks, once it is idle */
export const GATES_KEPT = 'senchi-gates'
export const GATE_PHOTOS = 'senchi-gate-photos'
const KEY = 'senchi-gate-ends'
type Ends = Record<string, { at: number, photos: string[] }>
export function readEnds(): Ends {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Ends }
  catch { return {} }
}
export function writeEnds(ends: Ends): boolean {
  try {
    if (Object.keys(ends).length) localStorage.setItem(KEY, JSON.stringify(ends))
    else localStorage.removeItem(KEY)
    return true
  }
  catch { return false }
}
export async function dropKept(path: string, photos: string[] = []) {
  try {
    const { [path]: mine, ...others } = readEnds()
    await (await caches.open(GATES_KEPT)).delete(path, { ignoreSearch: true })
    const kept = await caches.open(GATE_PHOTOS)
    await Promise.all([...new Set([...photos, ...mine?.photos ?? []])].map(p => kept.delete(p, { ignoreSearch: true })))
    writeEnds(others)
  }
  catch { /* nothing kept; or tried again on the next page */ }
}
export async function dropEndedGates(now = Date.now()) {
  for (const [path, x] of Object.entries(readEnds())) if (!(x.at > now)) await dropKept(path)
}
