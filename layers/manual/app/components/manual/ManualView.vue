<script setup lang="ts">
/**
 * The in-app manual (#332, D91): pages from docs/manual, only those the
 * reader may open (GET /api/manual filters on the server, D92). Navigation on
 * the left, the page in the middle, its sections on the right, and search
 * over the whole text of every section the reader may see (GET
 * /api/manual/search, #666), best first, with the sentence that matches. Used under the back office
 * (`/admin/<org>/help`) and the Test Lab (`/lab/help`).
 */
interface Heading { id: string, text: string, level: number, description?: string }
interface ListPage { slug: string, title: string, order: number, description: string, headings: Heading[] }
interface Page { slug: string, title: string, description: string, headings: Heading[], html: string, prev: { slug: string, title: string } | null, next: { slug: string, title: string } | null }

const props = defineProps<{ base: string, slug?: string }>()
const route = useRoute()

const forRoute = typeof route.query.for === 'string' ? route.query.for : undefined
const { data: list } = await useFetch<{ pages: ListPage[], match: { slug: string, anchor: string | null } | null }>('/api/manual', {
  query: forRoute ? { for: forRoute } : {}
})
// "?" from a page: go straight to its section
if (!props.slug && list.value?.match) {
  await navigateTo(`${props.base}/${list.value.match.slug}${list.value.match.anchor ? `#${list.value.match.anchor}` : ''}`, { replace: true })
}

const { data: page, error } = props.slug
  ? await useFetch<Page>(`/api/manual/${props.slug}`)
  : { data: ref<Page | null>(null), error: ref(null) }

useHead({ title: () => page.value?.title ? `${page.value.title} · Help` : 'Help' })

// Opened from a search result or a link on another page, the router's own scroll runs before this page has
// drawn, so the section was never reached (#667): go to it once the page is on screen, and when the hash changes
function toSection() {
  let id = ''
  try {
    id = decodeURIComponent(route.hash.slice(1))
  }
  catch {
    return
  }
  if (id) nextTick(() => document.getElementById(id)?.scrollIntoView())
}
onMounted(toSection)
watch(() => route.hash, toSection)

const pages = computed(() => list.value?.pages ?? [])
const nav = computed(() => pages.value.map(p => ({ label: p.title, to: `${props.base}/${p.slug}`, active: p.slug === props.slug })))
const toc = computed(() => (page.value?.headings ?? []).filter(h => h.level === 2).map(h => ({ label: h.text, to: `#${h.id}` })))

const searchOpen = ref(false)
// Search runs on the server over every section's text (#666): the manual is too big to send to the phone, and
// sections for other readers must never reach it (D92). Empty, the box lists the pages
interface SearchResult { slug: string, anchor: string | null, page: string, heading: string, sentence: string }
const searchTerm = ref('')
const results = ref<SearchResult[]>([])
const searching = ref(false)
let asked = 0
let timer: ReturnType<typeof setTimeout> | undefined
watch(searchTerm, (q) => {
  clearTimeout(timer)
  if (!q.trim()) {
    // A search still on its way is dropped
    asked++
    results.value = []
    searching.value = false
    return
  }
  searching.value = true
  timer = setTimeout(async () => {
    const mine = ++asked
    try {
      const r = await $fetch<{ results: SearchResult[] }>('/api/manual/search', { query: { q } })
      if (mine === asked) results.value = r.results
    }
    catch {
      if (mine === asked) results.value = []
    }
    finally {
      if (mine === asked) searching.value = false
    }
  }, 200)
})
onBeforeUnmount(() => clearTimeout(timer))
const searchGroups = computed(() => searchTerm.value.trim()
  ? [{
      id: 'results',
      label: searching.value && !results.value.length ? 'Searching…' : 'In the manual',
      ignoreFilter: true,
      items: results.value.map(r => ({
        label: r.heading,
        suffix: r.heading === r.page ? undefined : r.page,
        description: r.sentence,
        to: `${props.base}/${r.slug}${r.anchor ? `#${r.anchor}` : ''}`,
        icon: r.anchor ? 'i-lucide-hash' : 'i-lucide-book-open'
      }))
    }]
  : [{ id: 'pages', label: 'Pages', items: pages.value.map(p => ({ label: p.title, description: p.description, to: `${props.base}/${p.slug}`, icon: 'i-lucide-book-open' })) }])

// Links between manual pages are plain <a> in the page's HTML: follow them without reloading the app
function follow(e: MouseEvent) {
  const a = (e.target as HTMLElement).closest('a')
  if (!a || a.target || e.metaKey || e.ctrlKey) return
  const url = new URL(a.getAttribute('href') ?? '', window.location.href)
  if (url.origin !== window.location.origin) return
  e.preventDefault()
  navigateTo(url.pathname + url.hash)
}
</script>

<template>
  <UPage>
    <template #left>
      <UPageAside>
        <UButton label="Search the manual" icon="i-lucide-search" color="neutral" variant="outline" block class="mb-4" @click="searchOpen = true" />
        <UNavigationMenu :items="nav" orientation="vertical" highlight />
      </UPageAside>
    </template>

    <!-- Phones: the side list is hidden, so search and the page list sit on top -->
    <div class="mt-4 flex gap-2 lg:hidden">
      <UButton label="Search" icon="i-lucide-search" color="neutral" variant="outline" @click="searchOpen = true" />
      <UButton v-if="slug" :to="base" label="All pages" icon="i-lucide-list" color="neutral" variant="ghost" />
    </div>

    <template v-if="slug && error">
      <UPageHeader title="Page not found" description="This page isn't in the manual, or isn't one you can open." />
      <UPageBody>
        <UButton :to="base" label="Manual home" icon="i-lucide-arrow-left" variant="ghost" />
      </UPageBody>
    </template>

    <template v-else-if="page">
      <UPageHeader :title="page.title" />
      <UPageBody>
        <!-- From docs/manual in this repository (D91), rendered on the server; never from user input -->
        <!-- eslint-disable-next-line vue/no-v-html -->
        <div class="manual-body" @click="follow" v-html="page.html" />
        <div class="mt-10 flex justify-between gap-4 border-t border-default pt-4 text-sm">
          <NuxtLink v-if="page.prev" :to="`${base}/${page.prev.slug}`" class="text-muted hover:text-highlighted">← {{ page.prev.title }}</NuxtLink><span v-else />
          <NuxtLink v-if="page.next" :to="`${base}/${page.next.slug}`" class="text-muted hover:text-highlighted">{{ page.next.title }} →</NuxtLink>
        </div>
      </UPageBody>
    </template>

    <template v-else>
      <UPageHeader title="Help" description="How each part of the app works, for what you do here. Press ? on any page to open its section." />
      <UPageBody>
        <!-- Ask Help (#666, D269): only when the server says this reader may ask -->
        <ManualAskHelp :base="base" @search="searchOpen = true" />
        <p v-if="!pages.length" class="text-muted">There are no manual pages for your account yet.</p>
        <UPageGrid v-else>
          <UPageCard v-for="p in pages" :key="p.slug" :title="p.title" :description="p.description" :to="`${base}/${p.slug}`" icon="i-lucide-book-open" />
        </UPageGrid>
      </UPageBody>
    </template>

    <template v-if="page && toc.length" #right>
      <UPageAside>
        <UPageLinks title="On this page" :links="toc" />
      </UPageAside>
    </template>

    <UModal v-model:open="searchOpen" title="Search the manual" description="Every section you can open, best match first">
      <template #content>
        <UCommandPalette
          v-model:search-term="searchTerm"
          :groups="searchGroups"
          :loading="searching"
          :ui="{ itemDescription: 'line-clamp-2 whitespace-normal text-muted' }"
          ignore-filter
          placeholder="Search the manual, or type how do I …"
          close
          @update:open="searchOpen = $event"
          @update:model-value="searchOpen = false"
        >
          <template #empty>
            <p class="px-4 py-6 text-center text-sm text-muted">{{ searching ? 'Searching…' : 'Nothing in the manual you can open has those words. Try fewer or other words.' }}</p>
          </template>
        </UCommandPalette>
      </template>
    </UModal>
  </UPage>
</template>

<style scoped>
.manual-body { line-height: 1.65; color: var(--ui-text); max-width: 72ch; }
.manual-body :deep(h2) { font-size: 1.25rem; font-weight: 600; margin: 2rem 0 0.75rem; color: var(--ui-text-highlighted); scroll-margin-top: 5rem; }
.manual-body :deep(h3) { font-size: 1.05rem; font-weight: 600; margin: 1.5rem 0 0.5rem; color: var(--ui-text-highlighted); scroll-margin-top: 5rem; }
.manual-body :deep(p), .manual-body :deep(ul), .manual-body :deep(ol), .manual-body :deep(table) { margin: 0 0 1rem; }
.manual-body :deep(ul) { list-style: disc; padding-left: 1.25rem; }
.manual-body :deep(ol) { list-style: decimal; padding-left: 1.25rem; }
.manual-body :deep(li) { margin: 0.25rem 0; }
.manual-body :deep(a) { color: var(--ui-primary); text-decoration: underline; text-underline-offset: 2px; }
.manual-body :deep(code) { font-size: 0.875em; padding: 0.1em 0.35em; border-radius: 0.25rem; background: var(--ui-bg-elevated); }
.manual-body :deep(table) { display: block; overflow-x: auto; border-collapse: collapse; font-size: 0.875rem; }
.manual-body :deep(th), .manual-body :deep(td) { border: 1px solid var(--ui-border); padding: 0.4rem 0.6rem; text-align: left; vertical-align: top; }
.manual-body :deep(th) { background: var(--ui-bg-elevated); font-weight: 600; }
.manual-body :deep(strong) { font-weight: 600; color: var(--ui-text-highlighted); }
</style>
