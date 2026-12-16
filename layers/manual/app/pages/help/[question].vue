<script setup lang="ts">
/**
 * One guest help answer, /help/<question> (#334, D183): the question, the
 * answer first, then its detail, the other questions in its topic, and
 * FAQPage JSON-LD with the same words (D34). The answer is the manual's own
 * Markdown, rendered on the server from docs/manual/ (trusted, never typed by
 * a user). Reads without JavaScript. Guest page: no Nuxt UI, no i18n.
 */
definePageMeta({ layout: 'guest', auth: false })

interface HelpAnswer {
  topic: { slug: string, title: string }
  question: { slug: string, question: string, answer: string, html: string }
  also: Array<{ slug: string, question: string }>
}

const route = useRoute()
const slug = String(route.params.question ?? '')
const { data, error } = await useFetch<HelpAnswer>(`/api/help/${encodeURIComponent(slug)}`)
if (error.value || !data.value) throw createError({ statusCode: 404, statusMessage: 'We don\'t have that question', fatal: true })
const help = data.value
const appName = useRuntimeConfig().public.appName || 'Senchi Experiences'
const site = useGeoSite()
// The whole answer as words, for search engines and assistants: the same as the page shows
const words = help.question.html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, '\'').replace(/\s+/g, ' ').trim()

useSeoMeta({
  title: `${help.question.question} · Help · ${appName}`,
  description: help.question.answer,
  ogTitle: help.question.question,
  ogDescription: help.question.answer,
  robots: 'index, follow'
})
useHead({
  titleTemplate: null,
  link: [{ rel: 'canonical', href: helpUrl(site, help.question.slug) }],
  script: ldScript([
    faqLd([{ q: help.question.question, a: words }])!,
    breadcrumbLd(site, [{ name: 'Help', path: '/help' }, { name: help.question.question, path: `/help/${help.question.slug}` }])
  ])
})
</script>

<template>
  <div class="mx-auto max-w-3xl px-4 pb-16 pt-6 font-sans">
    <nav aria-label="Breadcrumb" class="text-sm text-ds-ink-muted">
      <NuxtLink to="/help" class="underline">Help</NuxtLink>
      <span aria-hidden="true"> › </span>
      <NuxtLink :to="`/help#${help.topic.slug}`" class="underline">{{ help.topic.title }}</NuxtLink>
    </nav>
    <h1 class="mt-3 font-heading text-[1.875rem] font-extrabold leading-[1.15] tracking-[-0.02em]">{{ help.question.question }}</h1>
    <!-- eslint-disable-next-line vue/no-v-html -- the manual's own Markdown, rendered on the server (docs/code/36) -->
    <div class="h-answer mt-4" v-html="help.question.html" />

    <section v-if="help.also.length" class="mt-10" aria-labelledby="also">
      <h2 id="also" class="text-xs font-extrabold uppercase tracking-wide text-ds-ink-muted">Also asked</h2>
      <ul class="mt-2 divide-y divide-ds-line">
        <li v-for="x in help.also" :key="x.slug">
          <NuxtLink :to="`/help/${x.slug}`" class="block py-3 font-bold hover:underline">{{ x.question }}</NuxtLink>
        </li>
      </ul>
    </section>

    <p class="mt-10 text-sm text-ds-ink-muted">
      <NuxtLink to="/help" class="font-bold text-ds-ink underline">All help</NuxtLink>
      · Not answered? Tap <b class="text-ds-ink">Ask a person</b> at the top and a person answers on WhatsApp.
    </p>
  </div>
</template>

<style scoped>
.h-answer { font-size: 1rem; line-height: 1.6; }
/* Answer first: the first paragraph is the answer, so it reads largest */
.h-answer :deep(p:first-child) { font-size: 1.1875rem; line-height: 1.45; font-weight: 600; }
.h-answer :deep(p + p), .h-answer :deep(ul), .h-answer :deep(ol) { margin-top: 0.875rem; }
.h-answer :deep(ul) { padding-left: 1.25rem; list-style: disc; }
.h-answer :deep(a) { font-weight: 700; text-decoration: underline; }
a:focus-visible, .h-answer :deep(a:focus-visible) { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
