import { chosenStart, roadReaches, type NearFrom } from '../../shared/utils/nearYou'
import { roughly, tidyTyped, type FoundPlace, type PlacesNow, type PlaceSuggestion } from '../../shared/utils/places'

/** Fewer letters name too many places to be worth asking */
const LETTERS_FIRST = 3
const PAUSE_MS = 300

/**
 * Places a map company knows for what the guest types, under our own towns
 * (#1270, D467). Nothing is asked unless one is chosen in System → Planner,
 * nor for one of our own towns typed whole. Only what is typed, and a start
 * they chose by name, is sent (`chosenStart()`), to our own server: never where
 * Near me or the map put them.
 */
export function usePlaceSearch(typed: Ref<string>, ours: () => string[], from: () => NearFrom | null, places: () => PlacesNow) {
  const more = ref<PlaceSuggestion[]>([])
  const looking = ref(false)
  const placing = ref(false)
  /** One for a whole search, however many letters: Google charges by it. Random, so it says nothing about anyone */
  let session = ''
  const ask = <T>(body: Record<string, unknown>) => $fetch<T>('/api/places', { method: 'POST', body: { ...body, session: session || undefined, told: places().company }, retry: 0, timeout: 8000 }).catch(() => null)

  let later: ReturnType<typeof setTimeout> | undefined
  watch(typed, () => {
    clearTimeout(later)
    more.value = []
    const words = tidyTyped(typed.value)
    looking.value = places().on && words.length >= LETTERS_FIRST && !ours().some(name => name.toLowerCase() === words.toLowerCase())
    if (!looking.value) return
    later = setTimeout(async () => {
      session ||= Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')
      const r = await ask<{ by: string, places: PlaceSuggestion[] }>({ do: 'suggest', typed: words, near: chosenStart(from()) })
      // They have typed on: a later answer is coming
      if (words !== tidyTyped(typed.value)) return
      looking.value = false
      more.value = r && r.by !== 'builtin' ? r.places.filter(p => !ours().includes(p.name)) : []
    }, PAUSE_MS)
  })
  onScopeDispose(() => clearTimeout(later))

  /** The start a suggestion stands for, to about a kilometre; null when it can't be had now, or no road from there reaches here */
  async function place(s: PlaceSuggestion): Promise<NearFrom | null | 'busy'> {
    if (placing.value) return 'busy'
    placing.value = true
    const r = await ask<{ place: FoundPlace }>({ do: 'locate', id: s.id })
    placing.value = false
    if (!r || !roadReaches(r.place)) return null
    // The place chosen ends the search; one that failed can be tapped again
    session = ''
    return { slug: null, name: s.name.slice(0, 40), ...roughly(r.place), ...(s.kind === 'town' ? {} : { spot: true as const }) }
  }
  return { more, looking, placing, place }
}
