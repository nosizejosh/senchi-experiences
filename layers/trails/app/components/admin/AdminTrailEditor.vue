<script setup lang="ts">
/**
 * The treasure editor (#128, D285), the same for the host (Catalogue → a
 * product → Treasure trail) and the partner who runs the walk (Treasure
 * trails). Either saves a draft; only the host has Publish, after saying
 * someone walked it with a phone. "Use where I'm standing" is for the person
 * on the route; the place goes only into the form until it's saved.
 */
import { EMPTY_TRAIL, TREASURE_KINDS, type Treasure, type TrailDoc } from '../../../shared/utils/trail'
import { mapsLink } from '../../../../catalogue/shared/utils/maps'
import type { TrailForEditor } from '../../../server/utils/trailData'

const props = defineProps<{ slug: string, productId: string, side: 'host' | 'partner' }>()
const toast = useToast()
const base = computed(() => `/api/${props.side}/${props.slug}/trails/${props.productId}`)
const { data, error, refresh } = await useFetch<TrailForEditor>(() => base.value)

const doc = ref<TrailDoc>(structuredClone(EMPTY_TRAIL))
const load = () => { doc.value = structuredClone(toRaw(data.value?.draft) ?? EMPTY_TRAIL) }
watch(data, load, { immediate: true })
const saved = computed(() => JSON.stringify(data.value?.draft ?? EMPTY_TRAIL))
const dirty = computed(() => JSON.stringify(doc.value) !== saved.value)
onBeforeRouteLeave(() => !dirty.value || confirm('Leave without saving the trail?'))

const at = ref<number | null>(null)
const one = computed(() => at.value == null ? null : doc.value.treasures[at.value] ?? null)
const place = ref('')
const placeError = ref('')
const form = ref<HTMLElement | null>(null)
function pick (i: number | null) {
  at.value = i
  placeError.value = ''
  const t = i == null ? null : doc.value.treasures[i]
  place.value = t && (t.lat || t.lng) ? `${t.lat}, ${t.lng}` : ''
  // On a phone the form is under the list: bring it up, or a tap looks like it did nothing
  if (t && import.meta.client && !matchMedia('(min-width: 1024px)').matches) nextTick(() => form.value?.scrollIntoView({ block: 'start' }))
}
watch(place, (v) => {
  if (!one.value) return
  const m = v.trim().match(/^(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)$/)
  placeError.value = v.trim() && !m ? 'Two numbers with a comma, like 6.2427, 0.0960' : ''
  if (m) Object.assign(one.value, { lat: Number(m[1]), lng: Number(m[2]) })
})
const newId = () => [...crypto.getRandomValues(new Uint8Array(8))].map(b => (b % 36).toString(36)).join('')
function add () {
  const from = doc.value.treasures.at(-1) ?? data.value?.product.place
  const t: Treasure = { id: newId(), kind: 'story', name: '', hint: '', story: '', lat: from?.lat ?? 0, lng: from?.lng ?? 0, byWater: false, opens: null, closes: null, photo: null, audio: null }
  doc.value.treasures.push(t)
  pick(doc.value.treasures.length - 1)
}
function shift (i: number, by: 1 | -1) {
  const list = doc.value.treasures
  const [t] = list.splice(i, 1)
  if (t) list.splice(i + by, 0, t)
  // The form follows the treasure it was showing, without jumping to it
  if (at.value === i) at.value = i + by
  else if (at.value === i + by) at.value = i
}
function remove (i: number) {
  doc.value.treasures.splice(i, 1)
  pick(null)
}
const finding = ref(false)
const accuracy = ref<number | null>(null)
function standHere () {
  placeError.value = ''
  accuracy.value = null
  if (!('geolocation' in navigator)) { placeError.value = 'This device doesn\'t give its place'; return }
  finding.value = true
  navigator.geolocation.getCurrentPosition(
    (p) => {
      finding.value = false
      accuracy.value = Math.round(p.coords.accuracy)
      place.value = `${p.coords.latitude.toFixed(6)}, ${p.coords.longitude.toFixed(6)}`
    },
    () => { finding.value = false; placeError.value = 'Location is off, or there\'s no signal from the sky here. Paste the numbers instead.' },
    { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 }
  )
}
const photo = computed({
  get: () => one.value?.photo ?? { src: '', alt: '', credit: '' },
  set: () => {}
})
function setPhoto (k: 'src' | 'alt' | 'credit', v: string) {
  if (!one.value) return
  const p = { src: photo.value.src, alt: photo.value.alt, credit: photo.value.credit ?? '', [k]: v }
  one.value.photo = p.src || p.alt || p.credit ? { src: p.src, alt: p.alt, ...(p.credit ? { credit: p.credit } : {}) } : null
}

const busy = ref(false)
const asking = ref<'on' | 'off' | null>(null)
const walked = ref(false)
const why = (e: unknown) => (e as { data?: { statusMessage?: string, data?: { blockers?: string[] } } })?.data
async function save () {
  busy.value = true
  try {
    await $fetch(base.value, { method: 'PUT', body: { trail: doc.value, version: data.value!.version } })
    await refresh()
    toast.add({ title: 'Draft saved', description: props.side === 'partner' ? 'The host publishes it when it\'s ready.' : 'Guests see it once you publish.', color: 'success' })
    return true
  }
  catch (e) {
    toast.add({ title: why(e)?.statusMessage ?? 'Could not save', color: 'error' })
    return false
  }
  finally { busy.value = false }
}
async function publish (on: boolean) {
  busy.value = true
  try {
    await $fetch(`${base.value}/publish`, { method: 'POST', body: { on, version: data.value!.version, ...(on ? { walked: walked.value } : {}) } })
    asking.value = null
    walked.value = false
    await refresh()
    toast.add({ title: on ? 'Published' : 'Taken down', color: 'success' })
  }
  catch (e) {
    toast.add({ title: why(e)?.statusMessage ?? 'Could not publish', description: why(e)?.data?.blockers?.join('; '), color: 'error' })
  }
  finally { busy.value = false }
}

/* A plan of the trail: north up, in order, so a slipped number stands out. No map tiles: no other company sees who edits */
const plan = computed(() => {
  const pts = doc.value.treasures.filter(t => t.lat || t.lng)
  if (pts.length < 2) return null
  const k = Math.cos(pts[0]!.lat * Math.PI / 180)
  const xs = pts.map(p => p.lng * k)
  const ys = pts.map(p => p.lat)
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const scale = Math.min(560 / Math.max(1e-9, x1 - x0), 180 / Math.max(1e-9, y1 - y0))
  const out = pts.map((p, i) => ({ n: doc.value.treasures.indexOf(p) + 1, x: 300 + (xs[i]! - (x0 + x1) / 2) * scale, y: 110 - (ys[i]! - (y0 + y1) / 2) * scale, wet: p.byWater }))
  return { dots: out, line: out.map(d => `${d.x},${d.y}`).join(' '), across: Math.round(Math.hypot((x1 - x0) * 111_300, (y1 - y0) * 110_600)) }
})
const KINDS = Object.entries(TREASURE_KINDS).map(([value, label]) => ({ value, label }))
const MODES = [{ label: 'A walk', value: 'walk' }, { label: 'A boat trip (never opens the camera)', value: 'boat' }]
</script>

<template>
  <UAlert v-if="error" color="error" variant="subtle" title="Could not load the trail" :description="error.statusMessage || error.message" />
  <div v-else-if="data" class="grid max-w-6xl gap-6 lg:grid-cols-[1fr_24rem]">
    <div class="min-w-0 space-y-6">
      <UAlert v-if="data.product.onWater && doc.mode === 'walk'" color="warning" variant="subtle" title="This trip goes on the water" description="Choose A boat trip, unless guests are on land, away from the edge, at every treasure." />
      <UCard>
        <template #header>
          <h2 class="font-semibold">The trail</h2>
          <p class="text-sm text-muted">Stories and viewpoints pinned along {{ data.product.name }}. A guest's phone opens each one when they reach it.</p>
        </template>
        <fieldset :disabled="!data.canEdit" class="space-y-4">
          <UFormField label="Title"><UInput v-model="doc.title" :maxlength="60" placeholder="Find what the gorge is hiding" class="w-full" /></UFormField>
          <UFormField label="Introduction" hint="Up to 400 characters"><UTextarea v-model="doc.intro" :maxlength="400" :rows="3" class="w-full" /></UFormField>
          <UFormField label="It happens on"><USelect v-model="doc.mode" :items="MODES" class="w-full sm:w-80" /></UFormField>
        </fieldset>
      </UCard>

      <UCard>
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="font-semibold">Treasures, {{ doc.treasures.length }} of {{ data.maxTreasures }}</h2>
            <UButton v-if="data.canEdit" icon="i-lucide-plus" color="neutral" variant="outline" label="Add a treasure" :disabled="doc.treasures.length >= data.maxTreasures" @click="add" />
          </div>
        </template>
        <p v-if="!doc.treasures.length" class="text-sm text-muted">None yet. Add one while you stand at it, or paste its numbers from Google Maps.</p>
        <ol v-else class="divide-y divide-default" aria-label="Treasures in order">
          <li v-for="(t, i) in doc.treasures" :key="t.id" class="flex items-center gap-3 py-2.5">
            <span class="w-6 shrink-0 text-sm font-semibold tabular-nums">{{ i + 1 }}</span>
            <button type="button" class="min-w-0 flex-1 text-left" :aria-pressed="at === i" @click="pick(i)">
              <span class="block truncate font-medium" :class="at === i ? 'text-primary' : 'text-highlighted'">{{ t.name || 'New treasure' }}</span>
              <span class="block truncate text-xs text-muted">{{ TREASURE_KINDS[t.kind] }} · {{ t.lat }}, {{ t.lng }}<template v-if="t.byWater"> · by the water</template><template v-if="t.audio"> · with sound</template><template v-if="t.opens"> · {{ t.opens }} to {{ t.closes }}</template></span>
            </button>
            <template v-if="data.canEdit">
              <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-arrow-up" :disabled="i === 0" :aria-label="`Move ${t.name || 'this'} up`" @click="shift(i, -1)" />
              <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-arrow-down" :disabled="i === doc.treasures.length - 1" :aria-label="`Move ${t.name || 'this'} down`" @click="shift(i, 1)" />
              <UButton size="xs" color="error" variant="ghost" :aria-label="`Remove ${t.name || 'this treasure'}`" @click="remove(i)">Remove</UButton>
            </template>
          </li>
        </ol>
      </UCard>

      <UCard v-if="plan">
        <template #header>
          <h2 class="font-semibold">Where they sit</h2>
          <p class="text-sm text-muted">North is up; the line follows the order. About {{ plan.across.toLocaleString('en-GB') }} metres corner to corner.</p>
        </template>
        <svg viewBox="0 0 600 220" class="w-full rounded-md bg-elevated" role="img" :aria-label="`Plan of ${plan.dots.length} treasures in order, about ${plan.across} metres corner to corner`">
          <polyline :points="plan.line" fill="none" stroke="var(--ds-lagoon-deep)" stroke-width="2" stroke-dasharray="5 6" />
          <g v-for="d in plan.dots" :key="d.n">
            <circle :cx="d.x" :cy="d.y" r="11" :fill="d.wet ? 'var(--ds-calm)' : 'var(--ds-sun)'" stroke="#222" stroke-width="1.5" />
            <text :x="d.x" :y="d.y + 4" text-anchor="middle" font-size="11" font-weight="700" fill="#222">{{ d.n }}</text>
          </g>
        </svg>
      </UCard>
    </div>

    <aside class="min-w-0 space-y-6">
      <UCard>
        <template #header>
          <div class="flex items-center justify-between gap-2">
            <h2 class="font-semibold">Publishing</h2>
            <UBadge :color="data.live ? 'success' : 'neutral'" variant="subtle">{{ data.live ? 'Guests see it' : 'Not published' }}</UBadge>
          </div>
        </template>
        <div class="space-y-3 text-sm">
          <p v-if="data.live">Guests see {{ data.live.count }} {{ data.live.count === 1 ? 'treasure' : 'treasures' }}, published {{ data.live.publishedAt.slice(0, 10) }}.<template v-if="data.changed"> The draft here is different.</template></p>
          <p v-if="data.live && !data.product.published" class="text-warning">The product isn't published, so guests can't open its trail.</p>
          <ul v-if="data.blockers.length" class="space-y-1 text-muted" aria-label="Before it can be published">
            <li v-for="b in data.blockers" :key="b" class="flex gap-2"><UIcon name="i-lucide-circle-dashed" class="mt-0.5 size-4 shrink-0" />{{ b }}</li>
          </ul>
          <p v-if="side === 'partner'" class="text-muted">You write it and save it. The host publishes it once someone has walked it with a phone.</p>
          <div v-if="data.canEdit" class="flex flex-wrap gap-2">
            <UButton :loading="busy" :disabled="!dirty" label="Save draft" :variant="data.canPublish && !dirty ? 'outline' : 'solid'" @click="save" />
            <UButton v-if="data.canPublish" :disabled="dirty || !data.version || data.blockers.length > 0 || !data.changed" color="primary" label="Publish" @click="asking = 'on'" />
            <UButton v-if="data.canPublish && data.live" color="warning" variant="outline" label="Take it down" @click="asking = 'off'" />
          </div>
          <p v-if="dirty" class="text-muted">Not saved yet.</p>
          <ULink v-if="data.version" :to="`/trail/${data.product.slug}?preview=1`" target="_blank" class="font-medium text-primary">Try the saved draft on a phone</ULink>
        </div>
      </UCard>

      <div v-if="one && at != null" ref="form" class="scroll-mt-4">
      <UCard>
        <template #header><h2 class="font-semibold">Treasure {{ at + 1 }}</h2></template>
        <fieldset :disabled="!data.canEdit" class="space-y-4">
          <UFormField label="Name" hint="Shown once found"><UInput v-model="one.name" :maxlength="60" class="w-full" /></UFormField>
          <UFormField label="Hint" hint="Shown while it's sealed"><UInput v-model="one.hint" :maxlength="80" placeholder="Something old, on your left" class="w-full" /></UFormField>
          <UFormField label="What it is"><USelect v-model="one.kind" :items="KINDS" class="w-full" /></UFormField>
          <UFormField label="Place" hint="Latitude, longitude" :error="placeError || undefined"><UInput v-model="place" placeholder="6.2427, 0.0960" class="w-full" /></UFormField>
          <div class="flex flex-wrap items-center gap-3">
            <UButton color="neutral" variant="outline" icon="i-lucide-map-pin" :loading="finding" label="Use where I'm standing" @click="standHere" />
            <ULink v-if="one.lat || one.lng" :to="mapsLink(`${one.lat}, ${one.lng}`)" target="_blank" class="text-sm font-medium text-primary">See it in Maps</ULink>
          </div>
          <p v-if="accuracy != null" class="text-sm" :class="accuracy > 20 ? 'text-warning' : 'text-muted'" role="status">Good to about {{ accuracy }} metres.<template v-if="accuracy > 20"> Wait a little under open sky and try again.</template></p>
          <UFormField label="The words" :hint="`${one.story.length} of 600`"><UTextarea v-model="one.story" :maxlength="600" :rows="6" class="w-full" /></UFormField>
          <UCheckbox v-model="one.byWater" label="By the water" description="Never opens the camera, and closes it nearby." />
          <div class="grid grid-cols-2 gap-3">
            <UFormField label="Opens" hint="Optional"><UInput :model-value="one.opens ?? ''" type="time" class="w-full" @update:model-value="v => { one!.opens = String(v) || null }" /></UFormField>
            <UFormField label="Closes" hint="Optional"><UInput :model-value="one.closes ?? ''" type="time" class="w-full" @update:model-value="v => { one!.closes = String(v) || null }" /></UFormField>
          </div>
          <UFormField label="Photo link" hint="Optional"><UInput :model-value="photo.src" placeholder="https://…" class="w-full" @update:model-value="v => setPhoto('src', String(v))" /></UFormField>
          <template v-if="one.photo">
            <UFormField label="What the photo shows"><UInput :model-value="photo.alt" :maxlength="200" class="w-full" @update:model-value="v => setPhoto('alt', String(v))" /></UFormField>
            <UFormField label="Photo credit" hint="Optional"><UInput :model-value="photo.credit ?? ''" :maxlength="120" class="w-full" @update:model-value="v => setPhoto('credit', String(v))" /></UFormField>
          </template>
          <UFormField label="Recording link" hint="Optional: .mp3, .m4a or .ogg"><UInput :model-value="one.audio ?? ''" placeholder="https://…" class="w-full" @update:model-value="v => { one!.audio = String(v) || null }" /></UFormField>
          <UButton v-if="data.canEdit" class="lg:hidden" block :loading="busy" :disabled="!dirty" label="Save draft" @click="save" />
        </fieldset>
      </UCard>
      </div>
    </aside>

    <UModal :open="asking === 'on'" title="Publish this trail?" :description="`Guests see these ${doc.treasures.length} treasures at once.`" @update:open="v => { if (!v) asking = null }">
      <template #body>
        <UCheckbox v-model="walked" label="Someone has walked it with a phone" description="Each treasure opened in the right place, none leads off the path or to an edge, and every one by the water is marked." />
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Not yet" color="neutral" variant="ghost" @click="asking = null" />
          <UButton label="Publish" :disabled="!walked" :loading="busy" @click="publish(true)" />
        </div>
      </template>
    </UModal>
    <UModal :open="asking === 'off'" title="Take this trail down?" description="Guests can't open it from now. A phone that kept it for a walk still has it. The draft stays here." @update:open="v => { if (!v) asking = null }">
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Keep it up" color="neutral" variant="ghost" @click="asking = null" />
          <UButton label="Take it down" color="warning" :loading="busy" @click="publish(false)" />
        </div>
      </template>
    </UModal>
  </div>
</template>
