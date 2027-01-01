<script setup lang="ts">
/**
 * One place on the guide, /guide/<place> (#1128, D514, D515, canvas row "The
 * guide"): what it is first, then how far I've got with it, what happens, and
 * what is good to know. One that can't be booked says its area and nearest
 * town and nothing nearer: the server gives this page no more than it shows.
 * Nothing but Tell me when needs the page's script.
 */
import type { Component } from 'vue'
import { GUIDE_STEPS, guideAreaPath, type GuideStory } from '../../../shared/utils/guide'

definePageMeta({ layout: 'guest', auth: false })

const route = useRoute()
const { data, error } = await useFetch<GuideStory>(`/api/guide/places/${encodeURIComponent(String(route.params.slug))}`)
if (error.value || !data.value) throw createError({ statusCode: error.value?.statusCode === 429 ? 429 : 404, statusMessage: error.value?.statusCode === 429 ? 'Too many requests. Try again in a minute.' : 'Page not found', fatal: true })
const p = computed(() => data.value!)
const offline = useGuideSignal()
// Light on data (#113): the drawing instead of the photo
const { light } = useGuestPrefs()
const brand = useSiteBrand()
const site = useGeoSite()
useThemeSkin(null)

const where = computed(() => p.value.town ? `Near ${p.value.town}` : p.value.area.name)
const cedis = computed(() => p.value.price && formatCedis(p.value.price.guestPricePesewas))
const srcset = computed(() => p.value.photo?.own ? `${p.value.photo.src}?w=480 480w, ${p.value.photo.src}?w=960 960w` : undefined)
const step = (i: number) => i < p.value.steps ? 'done' : i === p.value.steps ? 'next' : 'not yet'
const facts = computed(() => [
  { k: 'Where', v: p.value.bookable ? `${where.value}.${p.value.spot ? ' The exact spot is on its booking page.' : ''}` : `${where.value}. I'll show you the exact spot once you can book it.` },
  ...(p.value.when ? [{ k: 'When', v: p.value.when }] : []),
  ...(p.value.howLong ? [{ k: 'How long', v: p.value.howLong }] : [])
])

const tellSheet = shallowRef<Component | null>(null)
const telling = ref(false)
const loadTell = async () => { tellSheet.value ??= markRaw((await import('../../components/GuideTellSheet.vue')).default) }
// Here with no signal too (D150)
onNuxtReady(() => { if (!p.value.bookable) void loadTell().catch(() => {}) })
function tell() {
  telling.value = true
  void loadTell().catch(() => { telling.value = false })
}

useSeoMeta({
  title: () => `${p.value.title}, ${p.value.town ? `near ${p.value.town}` : p.value.area.name} · ${brand.name}`,
  description: () => p.value.lead,
  ogTitle: () => p.value.title,
  ogDescription: () => p.value.lead,
  ogImage: () => p.value.photo ? new URL(p.value.photo.src, `${site.origin}/`).href : undefined,
  robots: 'index, follow'
})
useHead(() => ({
  titleTemplate: null,
  link: [{ rel: 'canonical', href: guideUrl(site, p.value.slug) }],
  script: ldScript(guideLd(site, p.value)) as never
}))
</script>

<template>
  <article class="text-ds-ink">
    <GuideOffline :offline="offline" :read-at="p.readAt" />
    <div class="mx-auto max-w-2xl">
      <NuxtLink :to="guideAreaPath(p.area.slug)" class="back">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>{{ p.area.name }}
      </NuxtLink>
      <div class="aspect-[390/250] w-full overflow-hidden bg-ds-calm sm:rounded-ds-xl">
        <!-- Blocked, gone or light on data: the drawing stands in -->
        <ProductPhoto v-if="p.photo && !p.photo.own" :photo="p.photo" sizes="(min-width: 42rem) 42rem, 100vw" eager><LazyGuideDrawing :kind="p.kind" /></ProductPhoto>
        <img v-else-if="p.photo && !light" :src="`${p.photo.src}?w=960`" :srcset="srcset" sizes="(min-width: 42rem) 42rem, 100vw" :alt="p.photo.alt" fetchpriority="high" decoding="async" class="size-full object-cover">
        <LazyGuideDrawing v-else hydrate-never :kind="p.kind" />
      </div>
      <p v-if="p.photo?.credit" class="mt-1.5 px-4 text-sm text-ds-ink-muted">Photo: {{ p.photo.credit }}</p>
      <div class="flex flex-col gap-8 px-4 pt-5">
        <div class="flex flex-col gap-3">
          <GuideStatus :bookable="p.bookable" />
          <h1 class="font-heading text-[2.125rem] font-extrabold leading-[1.06] tracking-[-1px] text-balance">{{ p.title }}</h1>
          <p class="text-lg font-medium leading-snug" data-lead>{{ p.lead }}{{ p.bookable ? '' : ' You can\'t book it yet.' }}</p>
          <template v-if="p.bookable">
            <p v-if="cedis"><span class="text-[1.375rem] font-extrabold tracking-[-0.5px]">{{ p.price!.priceFrom ? 'From ' : '' }}{{ cedis }}</span> <span class="text-ds-ink-muted">{{ priceBasisLabel(p.price!.priceBasis) }}</span></p>
            <p v-if="offline" class="font-semibold">I need a signal to check a day and book it.</p>
            <template v-else>
              <NuxtLink :to="`/experiences/${p.book}`" class="go mt-1">See days and book</NuxtLink>
              <NuxtLink v-if="p.plan" :to="`${p.plan}&with=${p.book}`" class="quiet">Add it to a plan</NuxtLink>
            </template>
          </template>
          <template v-else>
            <button type="button" class="go mt-1" aria-haspopup="dialog" @click="tell">Tell me when</button>
            <p class="text-center text-ds-ink-muted">{{ offline ? 'I keep your number on this phone and send it later.' : 'One message, the day you can book it.' }}</p>
          </template>
        </div>

        <section aria-labelledby="far-h" class="flex flex-col gap-4">
          <h2 id="far-h" class="font-heading h3">How far I've got</h2>
          <ol class="steps">
            <li v-for="(s, i) in GUIDE_STEPS" :key="s" :class="`is-${step(i).replace(' ', '-')}`">
              <span class="dot"><svg v-if="step(i) === 'done'" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5" /></svg></span>
              <span>{{ s }}<span class="sr-only">, {{ step(i) }}</span></span>
            </li>
          </ol>
          <p>{{ p.stepsWords }}</p>
        </section>

        <section aria-labelledby="happens-h" class="flex flex-col gap-3">
          <h2 id="happens-h" class="font-heading h3">What happens</h2>
          <p v-for="(line, i) in p.story.split('\n')" :key="i">{{ line }}</p>
        </section>

        <section aria-labelledby="know-h">
          <h2 id="know-h" class="font-heading h3 mb-3">Good to know</h2>
          <dl>
            <div v-for="f in facts" :key="f.k" class="grid grid-cols-[88px_1fr] gap-3 border-t border-ds-line py-3.5"><dt class="font-bold">{{ f.k }}</dt><dd>{{ f.v }}</dd></div>
          </dl>
        </section>

        <GuideTip v-if="p.foundBy" :title="`Found by ${p.foundBy}`" :text="`${p.foundBy} told me about this one on WhatsApp. Know a place I don't?`" />

        <section v-if="p.near.length" aria-labelledby="near-h">
          <h2 id="near-h" class="font-heading h3 mb-3">Near it, on the guide</h2>
          <ul class="border-b border-ds-line"><li v-for="n in p.near" :key="n.slug"><GuideRow :place="n" /></li></ul>
        </section>

        <GuideTip v-if="!p.foundBy" title="Know a place I don't?" text="Tell me on WhatsApp. If I take it, your name can go on its page." />
      </div>
    </div>
    <component :is="tellSheet" v-if="telling && tellSheet" :place="p" :ready="p.near.filter(n => n.bookable).slice(0, 2)" @close="telling = false" />
  </article>
</template>

<style scoped>
.back { display: inline-flex; align-items: center; gap: 0.375rem; min-height: 48px; padding: 0 1rem; font-size: 0.875rem; font-weight: 700; }
.h3 { font-size: 1.25rem; font-weight: 700; line-height: 1.3; letter-spacing: -0.3px; }
.go, .quiet { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 52px; border-radius: var(--ds-radius-m); font-weight: 700; }
.go { background: var(--ds-primary); color: var(--ds-on-primary); font-size: 1.0625rem; }
.go:hover { background: var(--ds-primary-hover); }
.quiet { border: 1px solid var(--ds-line-strong); background: var(--ds-surface-raised); }
.quiet:hover { border-color: var(--ds-ink); }
.back:focus-visible, .go:focus-visible, .quiet:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
.steps { display: grid; grid-template-columns: repeat(4, 1fr); }
.steps li { position: relative; display: flex; flex-direction: column; align-items: center; gap: 0.5rem; font-size: 0.8125rem; font-weight: 600; text-align: center; }
.steps li::before { content: ""; position: absolute; top: 13px; left: -50%; width: 100%; height: 3px; background: #dedede; }
.steps li:first-child::before { display: none; }
.steps li.is-done::before { background: var(--ds-lagoon-deep); }
.dot { position: relative; z-index: 1; display: grid; place-items: center; width: 28px; height: 28px; border: 2px solid var(--ds-line-strong); border-radius: 50%; background: var(--ds-surface); color: #fff; }
.is-done .dot { border-color: var(--ds-lagoon-deep); background: var(--ds-lagoon-deep); }
.is-next .dot { border: 3px solid var(--ds-ink); background: var(--ds-sun); }
</style>
