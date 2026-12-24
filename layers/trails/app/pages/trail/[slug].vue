<script setup lang="ts">
/**
 * A treasure trail's own page, /trail/<product> (#128, D306; canvas "AR
 * treasure trail"): what's hidden, what this phone has found, how to stay
 * safe, and Start looking. Drawn on the server and light: the camera view
 * loads on that tap, and only then are the camera, place and compass asked
 * for. Everything also opens without a camera. ?preview=1 shows the draft to
 * the host's and partner's own people. Guest page: no Nuxt UI.
 */
import { TREASURE_KINDS, type GuestTrail } from '../../../shared/utils/trail'
import { keepForWalk, readFound } from '../../lib/trailKept'

definePageMeta({ layout: 'guest', auth: false })

const route = useRoute()
const slug = route.params.slug as string
const appName = useRuntimeConfig().public.appName || 'Senchi Experiences'
const { data, error } = await useFetch<GuestTrail>(`/api/trails/${slug}`, { query: route.query.preview === '1' ? { preview: '1' } : {} })
if (error.value || !data.value) throw createError({ statusCode: 404, statusMessage: 'Page not found', fatal: true })
useThemeSkin(null)
const t = computed(() => data.value!)
const total = computed(() => t.value.treasures.length)
const boat = computed(() => t.value.mode === 'boat')

/* Read after loading: the server can't know what this phone has found */
const found = ref<Set<string>>(new Set())
const foundHere = computed(() => t.value.treasures.filter(x => found.value.has(x.id)).length)
onMounted(() => { found.value = readFound(slug) })

const site = useGeoSite()
useSeoMeta({
  title: () => `${t.value.title} · ${appName}`,
  description: () => t.value.intro,
  robots: () => t.value.draft ? 'noindex, nofollow' : 'index, follow'
})
useHead(() => ({
  titleTemplate: null,
  link: [{ rel: 'canonical', href: trailUrl(site, slug) }],
  script: t.value.draft
    ? []
    : ldScript([
        { '@type': 'TouristTrip', 'name': t.value.title, 'description': t.value.intro, 'url': trailUrl(site, slug), 'provider': { '@type': 'Organization', 'name': t.value.partner } },
        breadcrumbLd(site, [{ name: t.value.product, path: `/experiences/${slug}` }, { name: t.value.title, path: `/trail/${slug}` }])
      ])
}))

const looking = ref(false)
const used = ref(false)
const loading = ref(false)
const lost = ref(false)
async function start () {
  // Fetched here, so a lost signal says so instead of doing nothing
  loading.value = true
  lost.value = !await import('../../components/TrailView.vue').then(() => true, () => false)
  loading.value = false
  if (lost.value) return
  used.value = true
  looking.value = true
}

const keeping = ref<'no' | 'busy' | 'yes' | 'failed'>('no')
const keptWords = ref('')
async function keep () {
  keeping.value = 'busy'
  const r = await keepForWalk(t.value)
  keeping.value = r.ok ? 'yes' : 'failed'
  const sound = t.value.treasures.some(x => x.audio) ? ' Recordings need a signal; their words don\'t.' : ''
  keptWords.value = !r.ok
    ? 'It couldn\'t be kept. Open this page once more with a signal and try again.'
    : r.photos === r.of ? `Kept on this phone${r.of ? ', photos too' : ''}.${sound}` : `Kept on this phone. For its photos too, open this page once more with a signal and tap again.${sound}`
}
</script>

<template>
  <article class="mx-auto max-w-2xl px-4 pt-6">
    <p v-if="t.draft" class="mb-4 rounded-ds-m border border-ds-line bg-ds-surface-muted px-4 py-3 text-sm text-ds-ink"><strong>Draft preview.</strong> Guests don't see this until Senchi publishes it.</p>
    <p class="text-sm text-theme-muted">Part of <NuxtLink :to="`/experiences/${slug}`" class="underline">{{ t.product }}</NuxtLink>, with {{ t.partner }}</p>
    <h1 class="mt-1 font-heading text-3xl leading-tight sm:text-4xl">{{ t.title }}</h1>
    <p class="mt-3 text-lg">{{ t.intro }}</p>
    <p class="mt-3">{{ total }} {{ total === 1 ? 'treasure is' : 'treasures are' }} hidden on this {{ boat ? 'trip. Each opens on your phone as the boat passes it.' : 'walk. Hold up your phone to see where they are, walk to one, stop, and it opens.' }}</p>

    <div v-if="foundHere" class="found mt-4">
      <TrailGem state="found" />
      <p><b>{{ foundHere }} of {{ total }} found</b><br><span class="text-sm">Kept on this phone only</span></p>
    </div>

    <button type="button" class="btn-main mt-4" :disabled="loading" @click="start">Start looking</button>
    <p v-if="lost" class="mt-2 text-sm font-bold" role="alert">It didn't load. Check your signal and try again.</p>
    <button type="button" class="btn-quiet mt-2.5" :disabled="keeping === 'busy'" @click="keep">{{ keeping === 'busy' ? 'Keeping it…' : 'Keep it for the walk, no signal needed' }}</button>
    <p class="mt-2 text-sm" role="status">{{ keptWords }}</p>

    <h2 class="mt-6 font-heading text-2xl">Before you go</h2>
    <ul class="rules mt-2">
      <template v-if="boat">
        <li><b>Hold on first.</b> There is no camera on a boat trip; the stories open as cards.</li>
      </template>
      <template v-else>
        <li><b>Stop, then look.</b> The view closes while you walk.</li>
        <li><b>Never at the water's edge.</b> Your camera stays off there, and whenever your phone can't tell where you are.</li>
      </template>
      <li><b>Your guide leads.</b> If they say put it away, put it away.</li>
      <li><b>It stays with you.</b> What your camera sees and where you are never leave your phone.</li>
    </ul>

    <h2 class="mt-6 font-heading text-2xl">On this trail</h2>
    <ul class="mt-1">
      <li v-for="x in t.treasures" :key="x.id" class="row">
        <TrailGem :state="found.has(x.id) ? 'found' : 'sealed'" />
        <p><b>{{ found.has(x.id) ? x.name : x.hint }}</b><br><span class="text-sm text-theme-muted">{{ TREASURE_KINDS[x.kind] }}<template v-if="x.audio">, with sound</template> · {{ found.has(x.id) ? 'found' : x.opens ? `open ${x.opens} to ${x.closes}` : 'opens when you get there' }}<template v-if="x.byWater && !boat"> · no camera here</template></span></p>
      </li>
    </ul>

    <ClientOnly>
      <LazyTrailView v-if="used" v-model:open="looking" v-model:found="found" :trail="t" />
    </ClientOnly>
  </article>
</template>

<style scoped>
.found { display: flex; align-items: center; gap: 0.75rem; padding: 0.75rem 0.875rem; border-radius: var(--ds-radius-l); background: var(--ds-surface-tint); color: var(--ds-ink); }
.btn-main, .btn-quiet { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 3.25rem; padding: 0 1.25rem; border-radius: 999px; font-weight: 800; }
.btn-main { background: var(--ds-primary); color: var(--ds-on-primary); }
.btn-quiet { min-height: 3rem; border: 1px solid var(--ds-line-strong); background: var(--ds-surface-raised); color: var(--ds-ink); font-weight: 700; }
.btn-main:focus-visible, .btn-quiet:focus-visible { outline: 2px solid var(--ds-focus); outline-offset: 2px; }
.rules { list-style: none; margin-bottom: 0; padding: 0.875rem 1rem; border: 1px solid var(--ds-line); border-radius: var(--ds-radius-l); display: grid; gap: 0.5rem; }
.row { display: flex; align-items: center; gap: 0.75rem; padding: 0.75rem 0; border-top: 1px solid var(--ds-line); }
</style>
