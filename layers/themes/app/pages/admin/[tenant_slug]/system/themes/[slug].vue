<script setup lang="ts">
/**
 * System → Themes → one theme (#124, D121, D122). Sections on the left, the
 * form in the middle, a phone preview drawn from the draft on the right
 * (design: "Chosen · theme editor" in the central design file). Edits save
 * as a draft by themselves; guests see nothing until Review and publish,
 * which lists every change against live, runs the checks and asks for
 * confirmation (a one-way door, D88). Sys-admins only: the server refuses
 * everyone else, page and API (D27).
 */
import type { BundleItem, ThemeProblem, ThemeRecord } from '../../../../../../shared/utils/themeRules'
import { WEEKDAYS } from '../../../../../../shared/utils/startDay'
import { contrastPairs, statusOrBundleChanged, themeChanges, themeProblems, themeRecordSchema } from '../../../../../../shared/utils/themeRules'

interface Version { version: number, publishedAt: string, changes: string[], by: string | null }
interface Detail {
  slug: string
  live: ThemeRecord
  draft: ThemeRecord | null
  draftUpdatedAt: string | null
  version: number
  versions: Version[]
  products: Record<string, 'published' | 'draft' | 'missing'>
  presets: Array<{ slug: string, name: string }>
  fonts: string[]
}
interface ProductHit { slug: string, name: string, kind: string, status: string, bookingMode: string, supplier: string, supplierSlug: string }

const route = useRoute()
const toast = useToast()
const slug = computed(() => String(route.params.slug))
const tenant = computed(() => String(route.params.tenant_slug))
const { data, error, refresh } = await useFetch<Detail>(() => `/api/admin/themes/${slug.value}`)
useHead({ title: computed(() => data.value ? `${data.value.live.name} · Themes` : 'Theme') })

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v))
}
const form = ref<ThemeRecord | null>(null)
/** True while the form is being filled from the server, so that isn't saved back as an edit */
let applying = false
watch(data, (d) => {
  if (!d) return
  applying = true
  form.value = clone(d.draft ?? d.live)
  nextTick(() => { applying = false })
}, { immediate: true })
const r = computed(() => form.value!)
const content = computed(() => r.value.content)

// --- Sections -------------------------------------------------------------
const SECTIONS = [
  { id: 'wording', label: 'Wording' },
  { id: 'photos', label: 'Photos and clip' },
  { id: 'look', label: 'Look' },
  { id: 'bundle', label: 'Default bundle' },
  { id: 'addOns', label: 'Add-ons' },
  { id: 'questions', label: 'Questions and search' },
  { id: 'status', label: 'Status' }
] as const
type SectionId = (typeof SECTIONS)[number]['id']
const section = ref<SectionId>('wording')

// --- Checks, live ---------------------------------------------------------
const problems = computed<ThemeProblem[]>(() => form.value ? themeProblems(form.value) : [])
const problemsIn = (id: SectionId) => problems.value.filter(p => p.section === id)
const pairs = computed(() => contrastPairs(r.value.tokens))
const productState = (p: string) => data.value?.products[p] ?? 'missing'
/** D121: bookable needs every bundle item published, checked when status or bundle changes */
const blockers = computed(() => {
  if (!form.value || !data.value || r.value.status !== 'bookable') return [] as BundleItem[]
  return statusOrBundleChanged(data.value.live, r.value) ? r.value.defaultBundle.filter(b => stateOf(b.product) !== 'published') : []
})
/** A bookable theme sells under a policy that exists (the server refuses otherwise) */
const presetMissing = computed(() => r.value.status === 'bookable' && !!r.value.policyPreset && !(data.value?.presets ?? []).some(p => p.slug === r.value.policyPreset))
const unsellable = computed(() => r.value.defaultBundle.filter(b => stateOf(b.product) !== 'published'))
const changes = computed(() => form.value && data.value ? themeChanges(data.value.live, form.value) : [])
const changeCount = (id: SectionId) => {
  const map: Record<string, SectionId> = { Name: 'wording', Tagline: 'wording', Summary: 'wording', Intro: 'wording', 'Hero photo and clip': 'photos', 'Photo set': 'photos', Look: 'look', 'Default bundle': 'bundle', 'Add-ons': 'addOns', Upsell: 'addOns', Questions: 'questions', 'Search title and description': 'questions' }
  return changes.value.filter(c => (map[c] ?? (c.startsWith('Look') ? 'look' : 'status')) === id).length
}

// --- Draft autosave ---------------------------------------------------------
const saving = ref(false)
const savedAt = ref<string | null>(null)
const saveError = ref('')
watch(data, (d) => { savedAt.value = d?.draftUpdatedAt ?? null }, { immediate: true })
const hasDraft = computed(() => !!savedAt.value)
const shapeError = computed(() => {
  if (!form.value) return ''
  const p = themeRecordSchema.safeParse(form.value)
  return p.success ? '' : `${p.error.issues[0]?.path.join(' › ')}: ${p.error.issues[0]?.message}`
})
let timer: ReturnType<typeof setTimeout> | undefined
watch(form, () => {
  if (applying) return
  clearTimeout(timer)
  if (shapeError.value) return
  timer = setTimeout(saveDraft, 900)
}, { deep: true })

async function saveDraft() {
  if (!form.value || shapeError.value) return
  saving.value = true
  saveError.value = ''
  try {
    const res = await $fetch<{ draftUpdatedAt: string }>(`/api/admin/themes/${slug.value}/draft`, { method: 'PUT', body: { record: form.value } })
    savedAt.value = res.draftUpdatedAt
  }
  catch (e) {
    const err = e as { data?: { statusMessage?: string }, message?: string }
    saveError.value = err.data?.statusMessage ?? err.message ?? 'Could not save the draft'
  }
  finally {
    saving.value = false
  }
}

async function discardDraft() {
  if (!confirm('Throw away the unpublished edits? The live theme stays as it is.')) return
  clearTimeout(timer)
  await $fetch(`/api/admin/themes/${slug.value}/draft`, { method: 'DELETE' })
  savedAt.value = null
  await refresh()
  toast.add({ title: 'Draft discarded', color: 'neutral' })
}

async function copyVersion(v: number) {
  const res = await $fetch<{ draftUpdatedAt: string }>(`/api/admin/themes/${slug.value}/draft`, { method: 'PUT', body: { fromVersion: v } })
  savedAt.value = res.draftUpdatedAt
  await refresh()
  toast.add({ title: `Version ${v} copied into the draft`, description: 'Review and publish it to put it live again.', color: 'neutral' })
}

const savedLabel = computed(() => {
  if (saving.value) return 'Saving…'
  if (saveError.value) return `Not saved: ${saveError.value}`
  if (shapeError.value) return `Not saved yet: ${shapeError.value}`
  if (!savedAt.value) return 'No unpublished edits'
  return `Draft saved ${new Date(savedAt.value).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
})

// --- Editing helpers --------------------------------------------------------
const STATUS_ITEMS = [
  { value: 'hidden', label: 'Hidden', description: 'No page; nobody can find it' },
  { value: 'interest', label: 'Interest list', description: 'The page shows a "tell me when it opens" sign-up' },
  { value: 'bookable', label: 'Bookable', description: 'Guests can plan and book it' }
]
const BOOKING_ITEMS = [
  { value: 'instant', label: 'Instant' }, { value: 'on_request', label: 'On request' }, { value: 'quote', label: 'Quote' }, { value: 'mixed', label: 'Mixed (items differ)' }
]
const ITEM_BOOKING = [{ value: 'instant', label: 'Instant' }, { value: 'on_request', label: 'On request' }, { value: 'quote', label: 'Quote' }]
const MOTION_ITEMS = [{ value: 'lively', label: 'Lively' }, { value: 'easy', label: 'Easy' }, { value: 'crisp', label: 'Crisp' }, { value: 'still', label: 'Still' }]
const COLOURS = [
  { key: 'background', label: 'Background' }, { key: 'surface', label: 'Surface (cards)' }, { key: 'ink', label: 'Text' },
  { key: 'accent', label: 'Accent (buttons)' }, { key: 'accentInk', label: 'Button label' }
] as const
const fontItems = computed(() => (data.value?.fonts ?? []).map(f => ({ value: f, label: f })))
// The body font isn't loaded on guest pages (D54); keep whatever the theme names
const bodyFontItems = computed(() => [...new Set([...(data.value?.fonts ?? []), 'Source Sans 3', r.value.tokens.bodyFont])].map(f => ({ value: f, label: f })))
/** How a group's split is paid on this occasion (#548, D192) */
const SPLIT_PAYS_ITEMS = [{ value: 'full', label: 'All at once' }, { value: 'deposit', label: 'Deposit first' }]
const START_DAY_ITEMS = WEEKDAYS.map((label, value) => ({ label, value }))
const presetItems = computed(() => (data.value?.presets ?? []).map(p => ({ value: p.slug, label: p.name })))

function setOptional(b: BundleItem, on: boolean) {
  if (on) b.optional = true
  else delete b.optional
}

function move<T>(list: T[], i: number, by: number) {
  const j = i + by
  if (j < 0 || j >= list.length) return
  const [x] = list.splice(i, 1)
  list.splice(j, 0, x as T)
}

// Hero media: kept in content.media; blank fields mean none
const photo = computed<{ src: string, alt: string, credit?: string }>(() => content.value.media?.photo ?? { src: '', alt: '' })
function setMedia(key: 'photo' | 'clip', v: Record<string, unknown> | null) {
  const m = { ...(content.value.media ?? {}) } as Record<string, unknown>
  m[key] = v
  if (!m.photo && !m.clip) delete content.value.media
  else content.value.media = m as typeof content.value.media
}
function updatePhoto(field: 'src' | 'alt' | 'credit', value: string) {
  const p: Record<string, string> = { ...photo.value, [field]: value }
  if (!p.credit) delete p.credit
  setMedia('photo', p.src || p.alt ? p : null)
}
const clip = computed(() => content.value.media?.clip ?? null)
function updateClip(field: 'src' | 'seconds', value: string) {
  const c: Record<string, unknown> = { src: clip.value?.src ?? '', seconds: clip.value?.seconds ?? 6, [field]: field === 'seconds' ? Number(value) : value }
  setMedia('clip', c.src ? c : null)
}

// Interest-list wording appears only when it's needed
watch(() => form.value?.status, (s) => {
  if (s === 'interest' && form.value && !form.value.content.interest) form.value.content.interest = { cta: 'Tell me when it opens', consentText: '' }
})
const groupSize = computed(() => r.value.groupSize ?? { min: 1, max: 10 })
function setGroup(k: 'min' | 'max', v: number | string) {
  r.value.groupSize = { ...groupSize.value, [k]: Number(v) || 1 }
}
const aboveMaxQuote = computed({
  get: () => r.value.groupSize?.aboveMaxBy === 'quote',
  set: (v: boolean) => {
    const g = { ...groupSize.value }
    if (v) g.aboveMaxBy = 'quote'
    else delete g.aboveMaxBy
    r.value.groupSize = g
  }
})
const upsellOffers = computed({
  get: () => r.value.upsell?.offers ?? false,
  set: (v: boolean) => { r.value.upsell = { ...(r.value.upsell ?? {}), offers: v } }
})

// Product search for the bundle and add-ons (every host's catalogue)
const query = ref('')
const hits = ref<ProductHit[]>([])
let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(query, (q) => {
  clearTimeout(searchTimer)
  if (q.trim().length < 2) { hits.value = []; return }
  searchTimer = setTimeout(async () => {
    hits.value = await $fetch<ProductHit[]>('/api/admin/theme-products', { query: { q } }).catch(() => [])
  }, 250)
})
const known = reactive<Record<string, string>>({})
function addToBundle(h: ProductHit) {
  if (r.value.defaultBundle.some(b => b.product === h.slug)) return
  r.value.defaultBundle.push({ product: h.slug, partner: h.supplierSlug, label: h.name.slice(0, 80), booking: (['instant', 'on_request', 'quote'].includes(h.bookingMode) ? h.bookingMode : 'on_request') as BundleItem['booking'] })
  known[h.slug] = h.status
  query.value = ''
}
function addAddOn(h: ProductHit) {
  if (!r.value.addOns.includes(h.slug)) r.value.addOns.push(h.slug)
  known[h.slug] = h.status
  query.value = ''
}
const stateOf = (p: string) => known[p] === 'published' ? 'published' : known[p] ? 'draft' : productState(p)
const STATE_LABEL = { published: 'Published', draft: 'Not published yet', missing: 'Not in any catalogue' } as const
// The live theme as guests have it: bookable, with bundle products not on sale (#428, D135)
const liveUnready = computed(() => data.value?.live.status === 'bookable' ? data.value.live.defaultBundle.filter(b => productState(b.product) !== 'published') : [])

// --- Review and publish -----------------------------------------------------
const reviewing = ref(false)
const looked = ref(false)
const publishing = ref(false)
const serverProblems = ref<string[]>([])
async function openReview() {
  clearTimeout(timer)
  await saveDraft()
  // Never review an older draft than the one on screen
  if (saveError.value) {
    toast.add({ title: 'The draft isn\'t saved', description: saveError.value, color: 'error' })
    return
  }
  looked.value = false
  serverProblems.value = []
  reviewing.value = true
}
const canPublish = computed(() => hasDraft.value && !saving.value && !saveError.value && !shapeError.value && !problems.value.length && !blockers.value.length && !presetMissing.value && changes.value.length > 0 && looked.value)
async function publish() {
  if (!data.value || !canPublish.value) return
  publishing.value = true
  serverProblems.value = []
  try {
    const res = await $fetch<{ version: number }>(`/api/admin/themes/${slug.value}/publish`, { method: 'POST', body: { confirm: true, version: data.value.version, draftUpdatedAt: savedAt.value } })
    reviewing.value = false
    savedAt.value = null
    await refresh()
    toast.add({ title: `Published as version ${res.version}`, description: 'Guests see it now.', color: 'success' })
  }
  catch (e) {
    const err = e as { data?: { statusMessage?: string, data?: { problems?: ThemeProblem[], blockers?: Array<{ label: string, reason: string }> } } }
    const d = err.data?.data
    serverProblems.value = [
      err.data?.statusMessage ?? 'Could not publish',
      ...(d?.problems ?? []).map(p => p.message),
      ...(d?.blockers ?? []).map(b => `${b.label}: ${b.reason}`)
    ]
  }
  finally {
    publishing.value = false
  }
}

// --- Preview ----------------------------------------------------------------
const previewMode = ref<'draft' | 'live'>('draft')
const shown = computed(() => previewMode.value === 'live' && data.value ? data.value.live : r.value)
const previewTokens = computed(() => safeTokens(shown.value.tokens))
const previewPhoto = computed(() => cleanThemeMedia(shown.value.content.media).photo)
</script>

<template>
  <div class="p-4 sm:p-6">
    <UAlert v-if="error" color="error" variant="subtle" title="Could not load the theme" :description="error.message" />

    <div v-else-if="data && form" class="space-y-5">
      <!-- A bookable theme whose bundle lost a product in Catalogue since it was published (#428, D135) -->
      <UAlert
        v-if="liveUnready.length"
        color="error"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        title="Guests can book this, but part of its bundle isn't on sale"
        :description="`${liveUnready.map(b => `${b.label}${productState(b.product) === 'missing' ? ' (in no catalogue)' : ''}`).join(', ')} ${liveUnready.length === 1 ? 'isn\'t' : 'aren\'t'} on sale in Catalogue: guests see ${liveUnready.length === 1 ? 'that stop' : 'those stops'} without a price. Publish ${liveUnready.length === 1 ? 'it' : 'them'} in Catalogue, or take ${liveUnready.length === 1 ? 'it' : 'them'} out of the default bundle and publish the theme.`"
      />

      <!-- Header -->
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="space-y-1">
          <NuxtLink :to="`/admin/${tenant}/system/themes`" class="text-sm text-muted hover:text-default">‹ Themes</NuxtLink>
          <div class="flex flex-wrap items-center gap-2">
            <h1 class="text-xl font-semibold text-highlighted">
              {{ data.live.name }}
            </h1>
            <UBadge :color="data.live.status === 'bookable' ? 'success' : 'neutral'" variant="subtle">
              Live: {{ STATUS_ITEMS.find(s => s.value === data!.live.status)?.label }}
            </UBadge>
            <UBadge v-if="hasDraft" color="warning" variant="subtle">
              Draft · {{ changes.length }} {{ changes.length === 1 ? 'change' : 'changes' }}
            </UBadge>
          </div>
          <p class="text-sm text-muted" aria-live="polite">
            {{ savedLabel }} · {{ data.version ? `version ${data.version} is live` : 'live from the seed file' }}
          </p>
        </div>
        <div class="flex flex-wrap gap-2">
          <UButton v-if="hasDraft" color="neutral" variant="outline" label="Discard draft" @click="discardDraft" />
          <UButton :disabled="!hasDraft || !!shapeError" label="Review and publish" @click="openReview" />
        </div>
      </div>

      <div class="flex flex-wrap items-start gap-6">
        <!-- Sections -->
        <nav aria-label="Theme sections" class="w-full sm:w-48 shrink-0 rounded-lg border border-default bg-default p-2 space-y-0.5">
          <button
            v-for="s in SECTIONS"
            :key="s.id"
            type="button"
            class="flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-elevated"
            :class="section === s.id ? 'bg-elevated font-semibold text-highlighted' : 'text-default'"
            :aria-current="section === s.id ? 'page' : undefined"
            @click="section = s.id"
          >
            <span>{{ s.label }}</span>
            <span v-if="problemsIn(s.id).length" class="text-error text-xs font-semibold">{{ problemsIn(s.id).length }} to fix</span>
            <span v-else-if="changeCount(s.id)" class="text-warning text-xs">{{ changeCount(s.id) }}</span>
          </button>
          <div class="mt-2 border-t border-default px-3 pt-3 pb-1 text-xs text-muted space-y-1">
            <p class="text-sm font-semibold text-highlighted">
              Can guests book it?
            </p>
            <p v-if="r.status !== 'bookable'">
              No: it's {{ r.status === 'interest' ? 'an interest list' : 'hidden' }}.
            </p>
            <p v-else-if="!unsellable.length">
              <span class="font-semibold text-success">Yes.</span> Every item in the bundle is published.
            </p>
            <p v-else>
              <span class="font-semibold text-error">Not every item.</span> {{ r.defaultBundle.length - unsellable.length }} of {{ r.defaultBundle.length }} bundle items are published; the page shows the others without a price.
            </p>
            <p>{{ data.version ? 'Published here, so the seed file leaves it alone.' : 'Once you publish here, the seed file stops changing it.' }}</p>
          </div>
        </nav>

        <!-- The open section -->
        <section class="min-w-0 flex-[999_1_22rem] rounded-lg border border-default bg-default p-5 space-y-4">
          <h2 class="text-base font-semibold text-highlighted">
            {{ SECTIONS.find(s => s.id === section)?.label }}
          </h2>
          <UAlert
            v-for="(p, i) in problemsIn(section)"
            :key="i"
            color="error"
            variant="subtle"
            :title="p.message"
          />

          <template v-if="section === 'wording'">
            <UFormField label="Name" hint="3 to 40 characters">
              <UInput v-model="r.name" class="w-full" />
            </UFormField>
            <UFormField label="Tagline" :hint="`${content.tagline?.length ?? 0} of 80`" help="Under the name, on its card and its page">
              <UInput v-model="content.tagline" class="w-full" />
            </UFormField>
            <UFormField label="Summary" :hint="`${content.summary?.length ?? 0} of 260`" help="Answer first: search engines and AI assistants read this">
              <UTextarea v-model="content.summary" :rows="3" autoresize class="w-full" />
            </UFormField>
            <UFormField label="Intro" help="The first paragraph of the page">
              <UTextarea v-model="content.intro" :rows="4" autoresize class="w-full" />
            </UFormField>
            <p class="text-xs text-muted">
              British English, plain and specific. Never promise what a partner hasn't agreed in writing, and no prices: they come from partner rates.
            </p>
          </template>

          <template v-else-if="section === 'photos'">
            <p class="text-sm text-muted">
              The hero photo behind the name. Use a file under <code>/media/</code> or an https link (upload in Files first). Without one, the page keeps its drawn postcard.
            </p>
            <UFormField label="Photo address">
              <UInput :model-value="photo.src" placeholder="/media/lake-day-out/hero.jpg" class="w-full" @update:model-value="v => updatePhoto('src', String(v))" />
            </UFormField>
            <UFormField label="What the photo shows" help="Read aloud by screen readers">
              <UInput :model-value="photo.alt" class="w-full" @update:model-value="v => updatePhoto('alt', String(v))" />
            </UFormField>
            <UFormField label="Credit (optional)">
              <UInput :model-value="photo.credit ?? ''" class="w-full" @update:model-value="v => updatePhoto('credit', String(v))" />
            </UFormField>
            <div class="grid gap-3 sm:grid-cols-[1fr_8rem]">
              <UFormField label="Clip address (optional)" help="Plays only when a guest taps See it move">
                <UInput :model-value="clip?.src ?? ''" class="w-full" @update:model-value="v => updateClip('src', String(v))" />
              </UFormField>
              <UFormField label="Seconds">
                <UInput type="number" :min="2" :max="30" :model-value="clip?.seconds ?? 6" @update:model-value="v => updateClip('seconds', String(v))" />
              </UFormField>
            </div>
            <UFormField label="Photo set" help="The folder of the theme's own photos, public/media/<set>">
              <UInput :model-value="r.photoSet ?? ''" class="w-full" @update:model-value="v => r.photoSet = String(v) || null" />
            </UFormField>
          </template>

          <template v-else-if="section === 'look'">
            <div class="grid gap-3 sm:grid-cols-2">
              <UFormField v-for="c in COLOURS" :key="c.key" :label="c.label">
                <div class="flex items-center gap-2">
                  <input v-model="r.tokens[c.key]" type="color" :aria-label="`${c.label} picker`" class="h-9 w-10 rounded border border-default bg-transparent">
                  <UInput v-model="r.tokens[c.key]" class="w-28" />
                </div>
              </UFormField>
            </div>
            <table class="w-full text-sm">
              <thead>
                <tr class="text-left text-muted">
                  <th class="py-1 font-medium">
                    Pair
                  </th><th class="font-medium">
                    Ratio
                  </th><th class="font-medium">
                    Result
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="p in pairs" :key="p.pair" class="border-t border-default" :class="p.passes ? '' : 'bg-error/5'">
                  <td class="py-2">
                    {{ p.pair }}
                  </td>
                  <td>{{ p.ratio.toFixed(1) }} : 1</td>
                  <td :class="p.passes ? 'text-success font-semibold' : 'text-error font-semibold'">
                    {{ p.passes ? 'Passes' : 'Too low: needs 4.5' }}
                  </td>
                </tr>
              </tbody>
            </table>
            <div class="grid gap-3 sm:grid-cols-2">
              <UFormField label="Heading font">
                <USelect v-model="r.tokens.headingFont" :items="fontItems" class="w-full" />
              </UFormField>
              <UFormField label="Body font" help="Guest pages use the phone's own font for body text (D54)">
                <USelect v-model="r.tokens.bodyFont" :items="bodyFontItems" class="w-full" />
              </UFormField>
              <UFormField label="Corners" hint="0 to 2rem">
                <UInput v-model="r.tokens.radius" class="w-full" />
              </UFormField>
              <UFormField label="Motion mood">
                <USelect v-model="r.tokens.motion" :items="MOTION_ITEMS" class="w-full" />
              </UFormField>
            </div>
            <p class="text-xs text-muted">
              Heading fonts come only from the self-hosted list; a new font needs a pull request.
            </p>
          </template>

          <template v-else-if="section === 'bundle' || section === 'addOns'">
            <p class="text-sm text-muted">
              {{ section === 'bundle'
                ? 'Picked for the guest when they choose this occasion; they can still take any item out. Bookable needs every item published: to launch with fewer, remove the ones that can\'t be sold yet.'
                : 'Extras offered with the plan.' }}
            </p>

            <ul v-if="section === 'bundle'" class="divide-y divide-default rounded-md border border-default">
              <li v-if="!r.defaultBundle.length" class="p-3 text-sm text-muted">
                Nothing in the bundle yet.
              </li>
              <li v-for="(b, i) in r.defaultBundle" :key="b.product" class="p-3 space-y-2">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-sm font-semibold text-highlighted flex-1 min-w-40">{{ b.product }} <span class="font-normal text-muted">· {{ b.partner }}</span></span>
                  <UBadge :color="stateOf(b.product) === 'published' ? 'success' : 'warning'" variant="subtle">
                    {{ STATE_LABEL[stateOf(b.product)] }}
                  </UBadge>
                  <UButton icon="i-lucide-arrow-up" color="neutral" variant="ghost" size="sm" :aria-label="`Move ${b.label} up`" :disabled="i === 0" @click="move(r.defaultBundle, i, -1)" />
                  <UButton icon="i-lucide-arrow-down" color="neutral" variant="ghost" size="sm" :aria-label="`Move ${b.label} down`" :disabled="i === r.defaultBundle.length - 1" @click="move(r.defaultBundle, i, 1)" />
                  <UButton icon="i-lucide-x" color="neutral" variant="ghost" size="sm" :aria-label="`Remove ${b.label}`" @click="r.defaultBundle.splice(i, 1)" />
                </div>
                <div class="grid gap-2 sm:grid-cols-[1fr_10rem_auto]">
                  <UInput v-model="b.label" aria-label="Label guests see" />
                  <USelect v-model="b.booking" :items="ITEM_BOOKING" aria-label="How it confirms" />
                  <UCheckbox :model-value="!!b.optional" label="Optional" @update:model-value="v => setOptional(b, !!v)" />
                </div>
              </li>
            </ul>

            <ul v-else class="divide-y divide-default rounded-md border border-default">
              <li v-if="!r.addOns.length" class="p-3 text-sm text-muted">
                No add-ons.
              </li>
              <li v-for="(a, i) in r.addOns" :key="a" class="flex items-center gap-2 p-3 text-sm">
                <span class="flex-1">{{ a }}</span>
                <UBadge :color="stateOf(a) === 'published' ? 'success' : 'warning'" variant="subtle">
                  {{ STATE_LABEL[stateOf(a)] }}
                </UBadge>
                <UButton icon="i-lucide-x" color="neutral" variant="ghost" size="sm" :aria-label="`Remove ${a}`" @click="r.addOns.splice(i, 1)" />
              </li>
            </ul>

            <UFormField :label="section === 'bundle' ? 'Add a product' : 'Add an add-on'" help="Search every host's products by name or address">
              <UInput v-model="query" icon="i-lucide-search" placeholder="e.g. cruise" class="w-full" />
            </UFormField>
            <ul v-if="hits.length" class="rounded-md border border-default divide-y divide-default">
              <li v-for="h in hits" :key="`${h.supplierSlug}-${h.slug}`">
                <button type="button" class="flex w-full items-center gap-2 p-2 text-left text-sm hover:bg-elevated" @click="section === 'bundle' ? addToBundle(h) : addAddOn(h)">
                  <span class="flex-1"><span class="font-medium">{{ h.name }}</span> <span class="text-muted">· {{ h.supplier }} · {{ h.slug }}</span></span>
                  <UBadge :color="h.status === 'published' ? 'success' : 'neutral'" variant="subtle">{{ h.status }}</UBadge>
                </button>
              </li>
            </ul>

            <div v-if="section === 'addOns'" class="grid gap-3 sm:grid-cols-2 border-t border-default pt-4">
              <USwitch v-model="upsellOffers" label="Offer extras at all" />
              <UFormField v-if="upsellOffers" label="Most extras offered at checkout">
                <UInput type="number" :min="0" :max="10" :model-value="r.upsell?.maxAtCheckout ?? 2" @update:model-value="v => r.upsell = { ...(r.upsell ?? { offers: true }), maxAtCheckout: Number(v) }" />
              </UFormField>
            </div>
          </template>

          <template v-else-if="section === 'questions'">
            <div v-for="(f, i) in content.faqs" :key="i" class="rounded-md border border-default p-3 space-y-2">
              <div class="flex items-center gap-2">
                <UInput v-model="f.q" class="flex-1" :aria-label="`Question ${i + 1}`" />
                <UButton icon="i-lucide-x" color="neutral" variant="ghost" size="sm" :aria-label="`Remove question ${i + 1}`" :disabled="content.faqs.length < 2" @click="content.faqs.splice(i, 1)" />
              </div>
              <UTextarea v-model="f.a" :rows="2" autoresize class="w-full" :aria-label="`Answer ${i + 1}`" />
            </div>
            <UButton icon="i-lucide-plus" color="neutral" variant="outline" label="Add a question" @click="content.faqs.push({ q: '', a: '' })" />
            <div class="border-t border-default pt-4 space-y-3">
              <UFormField label="Search title" :hint="`${content.seo?.title?.length ?? 0} of 70`">
                <UInput v-model="content.seo.title" class="w-full" />
              </UFormField>
              <UFormField label="Search description" :hint="`${content.seo?.description?.length ?? 0} of 170`">
                <UTextarea v-model="content.seo.description" :rows="2" autoresize class="w-full" />
              </UFormField>
            </div>
          </template>

          <template v-else-if="section === 'status'">
            <URadioGroup v-model="r.status" :items="STATUS_ITEMS" />
            <UAlert
              v-if="blockers.length"
              color="error"
              variant="subtle"
              title="Can't be published as bookable yet"
              :description="`Not published in Catalogue: ${blockers.map(b => b.label).join(', ')}. Publish them there, or take them out of the bundle.`"
            />
            <div class="grid gap-3 sm:grid-cols-2">
              <UFormField label="Order on the home page">
                <UInput v-model.number="r.order" type="number" :min="0" />
              </UFormField>
              <UFormField label="How it books">
                <USelect :model-value="r.booking ?? undefined" :items="BOOKING_ITEMS" placeholder="Choose" class="w-full" @update:model-value="v => r.booking = (v as ThemeRecord['booking'])" />
              </UFormField>
              <UFormField label="Policy">
                <USelect :model-value="r.policyPreset ?? undefined" :items="presetItems" placeholder="Choose" class="w-full" @update:model-value="v => r.policyPreset = String(v)" />
              </UFormField>
              <UFormField label="When a group splits the bill" help="Bookings made from now on. All at once: each share by the deadline. Deposit first: each share's deposit part by the deadline, the rest by the balance date. Does nothing when the policy takes everything up front.">
                <USelect :model-value="r.splitPays ?? 'full'" :items="SPLIT_PAYS_ITEMS" class="w-full" @update:model-value="v => r.splitPays = (v === 'deposit' ? 'deposit' : undefined)" />
              </UFormField>
              <UFormField label="Plans start on" help="The day the planner opens on when the guest hasn't chosen one, at least three days ahead. Guests can always change it.">
                <USelect v-model="r.startDay" :items="START_DAY_ITEMS" class="w-full" />
              </UFormField>
              <div class="grid grid-cols-2 gap-2">
                <UFormField label="Smallest group">
                  <UInput type="number" :min="1" :model-value="groupSize.min" @update:model-value="v => setGroup('min', v)" />
                </UFormField>
                <UFormField label="Largest group">
                  <UInput type="number" :min="1" :model-value="groupSize.max" @update:model-value="v => setGroup('max', v)" />
                </UFormField>
              </div>
              <UCheckbox v-model="aboveMaxQuote" label="Larger groups ask for a quote" />
            </div>
            <div v-if="r.status === 'interest' && content.interest" class="border-t border-default pt-4 space-y-3">
              <UFormField label="Sign-up button">
                <UInput v-model="content.interest.cta" class="w-full" />
              </UFormField>
              <UFormField label="Consent wording" help="Stored with each sign-up">
                <UTextarea v-model="content.interest.consentText" :rows="2" autoresize class="w-full" />
              </UFormField>
            </div>
            <div v-if="data.versions.length" class="border-t border-default pt-4 space-y-2">
              <h3 class="text-sm font-semibold text-highlighted">
                History
              </h3>
              <ul class="space-y-2 text-sm">
                <li v-for="v in data.versions" :key="v.version" class="flex flex-wrap items-center gap-2">
                  <span class="font-medium">Version {{ v.version }}</span>
                  <span class="text-muted">{{ new Date(v.publishedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) }}{{ v.by ? ` by ${v.by}` : '' }} · {{ v.changes.join(', ') }}</span>
                  <UButton size="xs" color="neutral" variant="outline" label="Copy into draft" @click="copyVersion(v.version)" />
                </li>
              </ul>
            </div>
          </template>
        </section>

        <!-- Phone preview -->
        <aside aria-label="Phone preview" class="w-full sm:w-[300px] shrink-0 flex flex-col items-center gap-3">
          <div class="flex gap-1" role="group" aria-label="Preview">
            <UButton size="xs" :variant="previewMode === 'draft' ? 'solid' : 'outline'" color="neutral" label="Draft" @click="previewMode = 'draft'" />
            <UButton size="xs" :variant="previewMode === 'live' ? 'solid' : 'outline'" color="neutral" label="Live" @click="previewMode = 'live'" />
          </div>
          <div class="w-[300px] h-[600px] overflow-y-auto rounded-[2.25rem] border-8 border-inverted" tabindex="0" aria-label="The theme page, drawn from the draft">
            <ThemeScope :slug="slug" :tokens="previewTokens" class="min-h-full bg-theme-bg text-theme-ink">
              <div class="relative h-44 bg-theme-surface flex items-end p-3" :style="{ background: previewPhoto ? undefined : `color-mix(in srgb, ${previewTokens.accent} 18%, ${previewTokens.background})` }">
                <img v-if="previewPhoto" :src="previewPhoto.src" :alt="previewPhoto.alt" class="absolute inset-0 h-full w-full object-cover">
                <span v-else class="text-xs text-theme-muted">Drawn postcard (no hero photo)</span>
              </div>
              <div class="p-4 space-y-3">
                <h3 class="text-2xl leading-tight">
                  {{ shown.name }}
                </h3>
                <p class="text-sm">
                  {{ shown.content.tagline }}
                </p>
                <p class="text-xs text-theme-muted">
                  {{ shown.content.summary }}
                </p>
                <div v-if="shown.defaultBundle.length" class="rounded-theme bg-theme-surface border border-theme-border p-3 text-xs space-y-1.5">
                  <p class="font-semibold">
                    In the day
                  </p>
                  <p v-for="b in shown.defaultBundle" :key="b.product" class="flex justify-between gap-2">
                    <span>{{ b.label }}</span><span class="text-theme-muted">{{ stateOf(b.product) === 'published' ? '' : 'to confirm' }}</span>
                  </p>
                </div>
                <span v-if="shown.status === 'bookable'" class="flex h-11 items-center justify-center rounded-theme bg-theme-accent text-theme-accent-ink text-sm font-semibold">Plan this day</span>
                <span v-else-if="shown.status === 'interest'" class="flex h-11 items-center justify-center rounded-theme bg-theme-accent text-theme-accent-ink text-sm font-semibold">{{ shown.content.interest?.cta || 'Tell me when it opens' }}</span>
                <p v-else class="text-xs text-theme-muted">
                  Hidden: guests can't open this page.
                </p>
                <div v-for="f in shown.content.faqs.slice(0, 2)" :key="f.q" class="text-xs border-t border-theme-border pt-2">
                  <p class="font-semibold">
                    {{ f.q }}
                  </p>
                </div>
              </div>
            </ThemeScope>
          </div>
          <p class="text-xs text-muted text-center">
            A quick sketch of the page from the {{ previewMode }}.
            <a :href="`${occasionPath(slug)}${previewMode === 'draft' ? '?preview=draft' : ''}`" target="_blank" rel="noopener" class="underline">Open the full {{ previewMode }} page</a>{{ previewMode === 'draft' && !hasDraft ? ' (no draft: shows live)' : '' }}.
          </p>
        </aside>
      </div>
    </div>

    <!-- Review and publish (D88: a one-way door) -->
    <UModal v-model:open="reviewing" :title="`Publish ${data?.live.name}?`" description="Guests, search engines and AI assistants see this at once. Pages already shared or saved can't be called back, so treat it as final.">
      <template #body>
        <div v-if="data && form" class="space-y-4 text-sm">
          <div class="space-y-2">
            <h3 class="font-semibold text-highlighted">
              What changes
            </h3>
            <p v-if="!changes.length" class="text-muted">
              The draft is the same as live: nothing to publish.
            </p>
            <ul v-else class="list-disc pl-5 space-y-1">
              <li v-for="c in changes" :key="c">
                {{ c }}
              </li>
            </ul>
          </div>
          <div class="space-y-2">
            <h3 class="font-semibold text-highlighted">
              Checks
            </h3>
            <p v-if="!problems.length && !blockers.length" class="text-success font-medium">
              Every check passes: contrast, fonts, wording, no prices and photos.
            </p>
            <p v-if="r.status === 'bookable' && unsellable.length && !blockers.length" class="text-muted">
              The status and bundle stay as they are live. {{ unsellable.length }} of {{ r.defaultBundle.length }} bundle items still can't be sold; guests see them as "to confirm" until they're published in Catalogue.
            </p>
            <UAlert v-for="(p, i) in problems" :key="`p${i}`" color="error" variant="subtle" :title="p.message" />
            <UAlert v-if="blockers.length" color="error" variant="subtle" title="Can't be bookable yet" :description="`Not published in Catalogue: ${blockers.map(b => b.label).join(', ')}.`" />
            <UAlert v-if="presetMissing" color="error" variant="subtle" title="Choose a policy that exists" description="A bookable theme sells under a policy preset: pick one in Status." />
            <UAlert v-for="(p, i) in serverProblems" :key="`s${i}`" color="error" variant="subtle" :title="p" />
          </div>
          <p class="text-muted">
            {{ data.version ? 'Every version is kept in History on the Status section.' : 'After this, the seed file stops changing this theme. Every version is kept in History.' }}
          </p>
          <UCheckbox v-model="looked" label="I've looked at the draft in the preview" />
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="outline" label="Keep editing" @click="reviewing = false" />
          <UButton :loading="publishing" :disabled="!canPublish" :label="`Publish ${changes.length} ${changes.length === 1 ? 'change' : 'changes'}`" @click="publish" />
        </div>
      </template>
    </UModal>
  </div>
</template>
