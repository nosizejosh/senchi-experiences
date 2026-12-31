import type { NearFrom } from '../../shared/utils/nearYou'

/**
 * Where a trip goes (To) and where it starts (From), shared by both doors,
 * the planner and a stay's page (#1270, D470). Kept on this phone only and
 * read after the page loads, so the server draws the same page for everyone
 * and never learns either; `flow-check` reads every request for both.
 */
export function useTrip() {
  const from = useState<NearFrom | null>('near-from', () => null)
  const to = useState<NearFrom | null>('near-to', () => null)
  // Read once: with storage off, what they chose lasts the visit
  const read = useState('near-read', () => false)
  onMounted(() => {
    if (read.value) return
    read.value = true
    try {
      from.value ??= keptPlace(localStorage.getItem(NEAR_FROM_KEY))
      to.value ??= keptPlace(localStorage.getItem(NEAR_TO_KEY))
    }
    catch { /* nothing kept */ }
  })
  /** `keep`: what the phone remembers, when that isn't the place itself (a map company's lasts the visit, D467) */
  function set(which: Ref<NearFrom | null>, key: string, place: NearFrom | null, keep: NearFrom | null) {
    which.value = place
    read.value = true
    try {
      if (keep) localStorage.setItem(key, JSON.stringify(keep))
      else localStorage.removeItem(key)
    }
    catch { /* storage off: for this visit only */ }
  }
  const setFrom = (f: NearFrom | null, keep: NearFrom | null = f) => set(from, NEAR_FROM_KEY, f, keep)
  const setTo = (t: NearFrom | null, keep: NearFrom | null = t) => set(to, NEAR_TO_KEY, t, keep)
  /** "Forget my place" forgets both */
  const forget = () => { setFrom(null); setTo(null) }
  return { from, to, setFrom, setTo, forget }
}
