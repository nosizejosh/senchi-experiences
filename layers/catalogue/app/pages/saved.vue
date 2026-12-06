<script setup lang="ts">
/**
 * Saved (#229, D51): the guest's named lists, kept on this phone. Pick a
 * list, plan a trip with it, share it on WhatsApp, rename or delete it.
 * Names, photos and prices come fresh from the public APIs; anything no
 * longer published says so. A shared link (`?name=&items=`) shows that list
 * read-only, with **Keep this list** to make it one of yours.
 */
import type { SavedItem, SavedList } from '../../shared/utils/savedLists'

definePageMeta({ layout: 'guest', auth: false })
useSeoMeta({ title: 'Saved', robots: 'noindex' })
useThemeSkin(null)

interface Product { slug: string, name: string, kind: string, partnerName: string, guestPricePesewas: number | null, priceBasis: string, photo: { src: string, alt: string, credit?: string } | null }
interface Theme { slug: string, name: string, tagline: string | null, status: string, tokens: Record<string, string> }

const route = useRoute()
const router = useRouter()
const saved = useSaved()
const toast = useGuestToast()
const { data: products } = await useFetch<Product[]>('/api/experiences', { default: () => [] })
const { data: themesReply } = await useFetch<Theme[] | { themes: Theme[] }>('/api/themes', { default: () => [] })
const themes = computed(() => Array.isArray(themesReply.value) ? themesReply.value : themesReply.value?.themes ?? [])
const productOf = (slug: string) => products.value.find(p => p.slug === slug)
const themeOf = (slug: string) => themes.value.find(t => t.slug === slug && t.status !== 'hidden')

/* A shared list in the address */
const shared = computed(() => readShared(route.query))
function keep() {
  if (!shared.value) return
  const id = saved.keepShared(shared.value)
  if (!id) {
    toast.add({ title: 'You have 20 lists, the most I keep. Delete one first.', tone: 'warning' })
    return
  }
  router.replace({ query: { list: id } })
  toast.add({ title: `Kept as ${saved.state.value.lists.find(l => l.id === id)?.name}` })
}

/* Your lists */
const lists = computed(() => saved.state.value.lists)
const currentId = computed(() => {
  const q = typeof route.query.list === 'string' ? route.query.list : null
  return lists.value.some(l => l.id === q) ? q! : saved.state.value.last ?? lists.value[0]?.id ?? null
})
const current = computed<SavedList | null>(() => lists.value.find(l => l.id === currentId.value) ?? null)
const pick = (id: string) => router.replace({ query: { list: id } })

const shown = computed<Array<{ kind: SavedItem['kind'], slug: string }>>(() => shared.value?.items ?? current.value?.items ?? [])
const groups = computed(() => {
  const stays: Product[] = []
  const things: Product[] = []
  const occasions: Theme[] = []
  const gone: Array<{ kind: SavedItem['kind'], slug: string }> = []
  for (const i of shown.value) {
    if (i.kind === 'occasion') {
      const t = themeOf(i.slug)
      if (t) occasions.push(t)
      else gone.push(i)
    }
    else {
      const p = productOf(i.slug)
      if (!p) gone.push(i)
      else if (p.kind === 'stay_night') stays.push(p)
      else things.push(p)
    }
  }
  return { stays, things, occasions, gone }
})

const plan = computed(() => current.value && !shared.value ? planFrom(current.value, slug => productOf(slug)?.kind) : null)
const planLabel = computed(() => !plan.value ? '' : plan.value.query?.stay ? 'Plan a stay with these' : plan.value.query?.with ? 'Plan a day with these' : 'Plan this occasion')

/* Share on WhatsApp: the list's name and slugs, nothing else */
const site = useRequestURL().origin
const shareLink = computed(() => {
  if (!current.value?.items.length) return null
  const q = new URLSearchParams(shareQuery(current.value)).toString()
  return `${site}/saved?${q}`
})
const whatsApp = computed(() => shareLink.value ? `https://wa.me/?text=${encodeURIComponent(`My list "${current.value!.name}" on Senchi: ${shareLink.value}`)}` : null)

/* Rename and delete */
const renaming = ref(false)
const newName = ref('')
const nameInput = ref<HTMLInputElement | null>(null)
function startRename() {
  newName.value = current.value?.name ?? ''
  renaming.value = true
  nextTick(() => nameInput.value?.select())
}
function rename() {
  if (current.value) {
    const before = current.value.name
    saved.renameList(current.value.id, newName.value)
    if (cleanListName(newName.value) && current.value.name === before && cleanListName(newName.value) !== before) toast.add({ title: 'You already have a list with that name.', tone: 'warning' })
  }
  renaming.value = false
}
const confirmDelete = ref(false)
function remove() {
  if (!current.value) return
  const name = current.value.name
  saved.deleteList(current.value.id)
  confirmDelete.value = false
  router.replace({ query: {} })
  toast.add({ title: `Deleted ${name}` })
}
watch(currentId, () => {
  renaming.value = false
  confirmDelete.value = false
})

const about = useApproxPrice()
const priceLine = (p: Product) => {
  const a = formatCedis(p.guestPricePesewas)
  if (!a) return null
  const basis = priceBasisLabel(p.priceBasis)
  return basis ? `${a} ${basis}` : a
}
const linkTo = (p: Product) => p.kind === 'stay_night' ? `/stays/${p.slug}` : `/experiences/${p.slug}`
</script>

<template>
  <div class="mx-auto max-w-6xl px-4 pb-16 pt-6">
    <!-- The heading is server-rendered so it paints at once (#239); the lists come from this phone -->
    <!-- A list someone shared -->
    <template v-if="shared">
      <p class="text-sm font-semibold text-ds-ink-muted">Shared with you</p>
      <h1 class="font-heading text-3xl font-extrabold tracking-tight">{{ shared.name }}</h1>
      <p class="mt-1 text-sm text-ds-ink-muted">Tap a heart to save any of these, or keep the whole list.</p>
      <div class="mt-4 flex flex-wrap gap-2">
        <button type="button" class="act is-main" @click="keep">Keep this list</button>
        <NuxtLink to="/saved" class="act">Your lists</NuxtLink>
      </div>
    </template>

    <template v-else>
      <h1 class="font-heading text-3xl font-extrabold tracking-tight">Saved</h1>
      <p class="mt-2 max-w-prose text-ds-ink-muted">
        Everything you've hearted, in lists you name: one for Mum's 60th, one for the team day. Plan a trip from a list, or send it to your group on WhatsApp.
      </p>
    </template>

    <ClientOnly>
      <!-- Your lists -->
      <template v-if="!shared">
        <p v-if="!lists.length" class="mt-4 font-semibold">
          Nothing saved yet. Tap the heart on anything you like and I'll keep it here.
        </p>
        <div v-if="!lists.length" class="mt-5 flex flex-wrap gap-2">
          <NuxtLink to="/?start=stays" class="act is-main">See stays</NuxtLink>
          <NuxtLink to="/#occasions" class="act">See occasions</NuxtLink>
        </div>

        <div v-if="lists.length" class="chips mt-4" role="tablist" aria-label="Your lists">
          <button v-for="l in lists" :key="l.id" type="button" role="tab" class="chip" :aria-selected="l.id === currentId" @click="pick(l.id)">
            {{ l.name }} <span class="opacity-70">{{ l.items.length }}</span>
          </button>
        </div>

        <section v-if="current" class="mt-5" :aria-label="current.name">
          <div v-if="renaming" class="flex max-w-md gap-2">
            <label class="sr-only" for="rename">List name</label>
            <input id="rename" ref="nameInput" v-model="newName" maxlength="40" class="name-input" @keydown.enter.prevent="rename" @keydown.esc="renaming = false">
            <button type="button" class="act is-main" @click="rename">Save name</button>
          </div>
          <h2 v-else class="font-heading text-xl font-extrabold">{{ current.name }}</h2>
          <div class="mt-3 flex flex-wrap gap-2">
            <NuxtLink v-if="plan" :to="plan" class="act is-main">{{ planLabel }}</NuxtLink>
            <a v-if="whatsApp" :href="whatsApp" target="_blank" rel="noopener" class="act">Share on WhatsApp</a>
            <button v-if="!renaming" type="button" class="act" @click="startRename">Rename</button>
            <button v-if="!confirmDelete" type="button" class="act" @click="confirmDelete = true">Delete list</button>
            <template v-else>
              <button type="button" class="act is-danger" @click="remove">Delete {{ current.name }}</button>
              <button type="button" class="act" @click="confirmDelete = false">Keep it</button>
            </template>
          </div>
          <p v-if="!current.items.length" class="mt-4 text-ds-ink-muted">Nothing in this list yet. Tap a heart and choose Change list to put things here.</p>
        </section>
      </template>

      <!-- What's in it -->
      <template v-for="g in [{ key: 'stays', title: 'Stays', items: groups.stays }, { key: 'things', title: 'Things to do', items: groups.things }]" :key="g.key">
        <section v-if="g.items.length" class="mt-8" :aria-labelledby="`h-${g.key}`">
          <h3 :id="`h-${g.key}`" class="font-heading text-lg font-bold">{{ g.title }}</h3>
          <ul class="grid-cards mt-3">
            <li v-for="p in g.items" :key="p.slug" class="relative">
              <NuxtLink :to="linkTo(p)" class="group block">
                <div class="photo"><ProductPhoto :photo="p.photo" sizes="(min-width: 1024px) 16rem, 50vw" decorative /></div>
                <p class="mt-2 font-bold group-hover:underline">{{ p.name }}</p>
                <p class="text-sm text-ds-ink-muted">{{ p.partnerName }}</p>
                <p v-if="priceLine(p)" class="mt-0.5 text-sm"><span class="font-bold">{{ priceLine(p) }}</span><span v-if="about(p.guestPricePesewas)" class="text-ds-ink-muted"> ({{ about(p.guestPricePesewas) }})</span></p>
              </NuxtLink>
              <SaveHeart :slug="p.slug" :name="p.name" class="absolute right-1 top-1" />
            </li>
          </ul>
        </section>
      </template>
      <section v-if="groups.occasions.length" class="mt-8" aria-labelledby="h-occ">
        <h3 id="h-occ" class="font-heading text-lg font-bold">Occasions</h3>
        <ul class="grid-cards mt-3">
          <li v-for="t in groups.occasions" :key="t.slug" class="relative">
            <OccasionPostcard :slug="t.slug" :name="t.name" :tagline="t.tagline" :status="t.status" :tokens="t.tokens" />
            <SaveHeart kind="occasion" :slug="t.slug" :name="t.name" class="absolute right-1 top-1" />
          </li>
        </ul>
      </section>
      <section v-if="groups.gone.length && !shared && current" class="mt-8" aria-labelledby="h-gone">
        <h3 id="h-gone" class="font-heading text-lg font-bold">No longer available</h3>
        <ul class="mt-2 space-y-2">
          <li v-for="i in groups.gone" :key="i.kind + i.slug" class="flex items-center justify-between gap-3 rounded-ds-m border border-ds-line px-3 py-2 text-sm">
            <span>{{ i.slug.replace(/-/g, ' ') }}</span>
            <button type="button" class="act" @click="saved.unsave(i.kind, i.slug, current.id)">Remove</button>
          </li>
        </ul>
      </section>

      <p v-if="lists.length && !shared" class="mt-10 max-w-prose text-[0.8125rem] text-ds-ink-muted">
        Your lists are kept on this phone, not on our server. Clearing your browser's data clears them; once you can sign in, they'll move to your account.
      </p>
    </ClientOnly>
  </div>
</template>

<style scoped>
.chips { display: flex; gap: 0.5rem; overflow-x: auto; scrollbar-width: none; padding-bottom: 2px; }
.chips::-webkit-scrollbar { display: none; }
.chip { flex: none; min-height: 44px; padding: 0 1rem; border: 1px solid var(--ds-line); border-radius: 999px; font-weight: 700; font-size: 0.875rem; color: var(--ds-ink); background: #fff; }
.chip[aria-selected="true"] { background: var(--ds-ink); border-color: var(--ds-ink); color: #fff; }
.act { display: inline-flex; align-items: center; min-height: 44px; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; font-weight: 700; font-size: 0.875rem; color: var(--ds-ink); background: #fff; }
.act.is-main { background: var(--ds-primary); border-color: var(--ds-primary); color: var(--ds-on-primary); }
.act.is-danger { background: var(--ds-danger); border-color: var(--ds-danger); color: #fff; }
.act:focus-visible, .chip:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
.name-input { flex: 1; min-width: 0; min-height: 44px; padding: 0 0.75rem; border: 1px solid var(--ds-line-strong); border-radius: var(--ds-radius-m); font-weight: 700; }
.grid-cards { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1.5rem 1rem; }
@media (min-width: 768px) { .grid-cards { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
@media (min-width: 1024px) { .grid-cards { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
.photo { position: relative; aspect-ratio: 1; overflow: hidden; border-radius: var(--ds-radius-l); background: var(--ds-calm); }
</style>
