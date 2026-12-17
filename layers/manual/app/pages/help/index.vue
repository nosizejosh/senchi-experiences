<script setup lang="ts">
/**
 * Guest help, /help (#334, D183; canvas "Help · B", one page per answer,
 * picked 16 Dec): four topics, then every question with its answer's first
 * sentence, each linking to its own page. Search is a plain form (?q=), so it
 * works without JavaScript; the server filters. Written in docs/manual/ as the
 * pages with `audience: [guest]`. Guest page: no Nuxt UI, no i18n.
 */
definePageMeta({ layout: 'guest', auth: false })

interface HelpList { q: string, topics: Array<{ slug: string, title: string, blurb: string, questions: Array<{ slug: string, question: string, answer: string }> }> }

const route = useRoute()
const asked = computed(() => typeof route.query.q === 'string' ? route.query.q.slice(0, 80) : '')
const { data } = await useFetch<HelpList>('/api/help', { query: { q: asked }, default: () => ({ q: '', topics: [] }) })
// What was searched, as the server read it: empty for no search, or one with no word of two letters or more
const q = computed(() => data.value.q)
const ask = useAskPerson()
const appName = useRuntimeConfig().public.appName || 'Senchi Experiences'
const site = useGeoSite()
const found = computed(() => data.value.topics.reduce((n, t) => n + t.questions.length, 0))

useSeoMeta({
  title: `Help · ${appName}`,
  description: 'Answers about cancelling, paying, getting to Senchi and what to bring, each on its own page.',
  ogTitle: `Help · ${appName}`,
  // A search's results are for the person searching, not for search engines
  robots: () => q.value ? 'noindex, follow' : 'index, follow'
})
useHead({
  titleTemplate: null,
  link: [{ rel: 'canonical', href: helpUrl(site) }],
  script: ldScript([breadcrumbLd(site, [{ name: 'Help', path: '/help' }])])
})
</script>

<template>
  <div class="mx-auto max-w-3xl px-4 pb-16 pt-6 font-sans">
    <h1 class="font-heading text-[1.875rem] font-extrabold leading-[1.1] tracking-[-0.02em]">How can I help?</h1>
    <form action="/help" method="get" role="search" class="h-search mt-4">
      <label for="help-q" class="sr-only">Search help</label>
      <input id="help-q" name="q" type="search" :value="asked" maxlength="80" placeholder="Try refund or airport" autocomplete="off">
      <button type="submit">Search</button>
    </form>

    <template v-if="q">
      <p class="mt-6 text-sm text-ds-ink-muted" role="status">
        {{ found ? `${found} ${found === 1 ? 'answer' : 'answers'} for "${q}"` : `Nothing for "${q}" yet. Try another word${ask ? ', or ask a person on WhatsApp' : ''}.` }}
        <NuxtLink to="/help" class="font-bold text-ds-ink underline">All help</NuxtLink>
      </p>
    </template>
    <nav v-else class="mt-6" aria-label="Help topics">
      <ul class="h-topics">
        <li v-for="t in data.topics" :key="t.slug">
          <a :href="`#${t.slug}`" class="h-topic">
            <span class="font-heading text-lg font-bold">{{ t.title }}</span>
            <span class="text-sm text-ds-ink-muted">{{ t.blurb }}</span>
          </a>
        </li>
      </ul>
    </nav>

    <section v-for="t in data.topics" :id="t.slug" :key="t.slug" class="mt-10 scroll-mt-4" :aria-labelledby="`h-${t.slug}`">
      <h2 :id="`h-${t.slug}`" class="font-heading text-xl font-bold">{{ t.title }}</h2>
      <ul class="mt-3 divide-y divide-ds-line">
        <li v-for="x in t.questions" :key="x.slug" class="py-3">
          <NuxtLink :to="`/help/${x.slug}`" class="group block">
            <span class="font-bold group-hover:underline">{{ x.question }}</span>
            <span class="mt-0.5 block text-sm text-ds-ink-muted">{{ x.answer }}</span>
          </NuxtLink>
        </li>
      </ul>
    </section>

    <p v-if="ask" class="mt-12 text-sm text-ds-ink-muted">Not here? <a :href="ask" target="_blank" rel="noopener" class="font-bold text-ds-ink underline">Ask a person on WhatsApp</a>.</p>
  </div>
</template>

<style scoped>
.h-search { display: flex; gap: 8px; }
.h-search input { flex: 1; min-width: 0; min-height: 48px; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: var(--ds-surface); font-size: 1rem; color: var(--ds-ink); }
.h-search button { min-height: 48px; padding: 0 1.25rem; border-radius: 999px; background: var(--ds-primary); color: var(--ds-on-primary); font-weight: 800; }
.h-topics { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; list-style: none; }
.h-topic { display: flex; flex-direction: column; gap: 2px; height: 100%; padding: 14px 16px; border: 1px solid var(--ds-line); border-radius: 18px; background: var(--ds-surface); }
.h-topic:hover { border-color: var(--ds-line-strong); }
a:focus-visible, .h-search input:focus-visible, .h-search button:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
