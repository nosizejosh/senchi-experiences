<script setup lang="ts">
/**
 * /organise (#892, D415, canvas "Organisers"): where someone becomes a tour
 * organiser and, once approved, runs their trips. Six answers fill in their
 * page as they go; a person reads it before anyone else sees it. Who is
 * signed in is asked once the page is on the phone, so the page itself is the
 * same for everyone.
 */
import type { OrganiserTrip } from '../../../server/utils/openTrips'

definePageMeta({ layout: 'guest', auth: false })
const brand = useSiteBrand()
useThemeSkin(null)
useSeoMeta({ title: `Organise group trips · ${brand.name}`, description: 'Take your people places: plan a day, share one link, and everyone pays their own share.', robots: 'noindex, follow' })
useHead({ titleTemplate: null })

interface Mine { slug: string, status: 'draft' | 'submitted' | 'changes' | 'approved' | 'declined', paused: boolean, pausedReason: string | null, note: string | null, name: string, photo: string | null, line: string | null, takes: string[], phone: string | null, licence: 'have' | 'applied' | 'none' | null, missing: { field: string, message: string }[] }
interface Me { on: boolean, signedIn: boolean, canStart: boolean, groupMax: number, page: Mine | null, name: string | null, trips: OrganiserTrip[] }
const me = ref<Me | null>(null)
const failed = ref(false)
const f = reactive({ name: '', line: '', takes: [] as string[], phone: '', licence: null as Mine['licence'] })
const agreed = ref(false)
const editing = ref(false)
const problem = ref<string | null>(null)
const missing = ref<string | null>(null)
const busy = ref<'' | 'save' | 'send' | 'photo'>('')
const page = computed(() => me.value?.page ?? null)
const approved = computed(() => page.value?.status === 'approved')
const formOpen = computed(() => !!me.value?.on && me.value.signedIn && (!page.value ? me.value.canStart : ['draft', 'changes'].includes(page.value.status) || (approved.value && editing.value)))
const support = whatsappLink(useRuntimeConfig().public.supportWhatsapp as string | undefined)
const origin = () => location.origin
const words = (e: unknown) => (e as { data?: { statusMessage?: string } })?.data?.statusMessage ?? 'That didn\'t work. Check your connection and try again.'

function fill(p: Mine | null, name: string | null) {
  f.name = p?.name ?? name ?? ''
  f.line = p?.line ?? ''
  f.takes = [...(p?.takes ?? [])]
  f.phone = p?.phone ?? ''
  f.licence = p?.licence ?? null
}
async function load() {
  failed.value = false
  try {
    me.value = await $fetch<Me>('/api/organiser/me')
    fill(me.value.page, me.value.name)
    // This phone's planner offers an approved organiser their larger groups (D418)
    keepOrganiserMax(me.value.on && approved.value && !page.value!.paused ? me.value.groupMax : null)
  }
  catch {
    failed.value = true
  }
}
onMounted(load)

const pick = (key: string) => { f.takes = f.takes.includes(key) ? f.takes.filter(x => x !== key) : [...f.takes, key] }
const address = computed(() => approved.value || (page.value && f.name.trim() === page.value.name) ? page.value!.slug : (organiserSlug(f.name) || 'your-name'))
async function save(): Promise<boolean> {
  problem.value = null
  try {
    const p = await $fetch<Mine>('/api/organiser/me', { method: 'PUT', body: { name: f.name, line: f.line || null, takes: f.takes, phone: f.phone || null, licence: f.licence } })
    me.value = { ...me.value!, page: p }
    return true
  }
  catch (e) {
    problem.value = words(e)
    return false
  }
}
async function keep() {
  busy.value = 'save'
  if (await save()) {
    editing.value = false
    useGuestToast().add({ title: approved.value ? 'Your page is changed.' : 'Saved. Come back to it any time.' })
  }
  busy.value = ''
}
async function send() {
  missing.value = null
  if (!agreed.value) {
    problem.value = 'Read the organiser agreement and tick that you have.'
    return
  }
  busy.value = 'send'
  if (await save()) {
    try {
      me.value = { ...me.value!, page: await $fetch<Mine>('/api/organiser/send', { method: 'POST', body: { agreed: ORGANISER_AGREEMENT } }) }
      window.scrollTo({ top: 0 })
    }
    catch (e) {
      problem.value = words(e)
      missing.value = (e as { data?: { data?: { missing?: { field: string }[] } } })?.data?.data?.missing?.[0]?.field ?? null
      if (missing.value) document.getElementById(`org-${missing.value}`)?.focus()
    }
  }
  busy.value = ''
}

/** Drawn smaller on the phone first: a camera's photo is far bigger than the page needs, and data costs money */
async function smaller(file: File): Promise<Blob> {
  try {
    const img = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const scale = Math.min(1, 1200 / Math.max(img.width, img.height))
    const c = document.createElement('canvas')
    c.width = Math.round(img.width * scale)
    c.height = Math.round(img.height * scale)
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    return await new Promise<Blob>(r => c.toBlob(b => r(b ?? file), 'image/jpeg', 0.86))
  }
  catch {
    return file
  }
}
async function choose(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  busy.value = 'photo'
  // The account is made by the first save; the photo belongs to it
  if (await save()) {
    try {
      const body = new FormData()
      body.append('photo', await smaller(file), 'photo.jpg')
      me.value = { ...me.value!, page: await $fetch<Mine>('/api/organiser/photo', { method: 'POST', body }) }
    }
    catch (err) {
      problem.value = words(err)
    }
  }
  input.value = ''
  busy.value = ''
}
const LICENCE = [{ key: 'have', label: 'I have one' }, { key: 'applied', label: 'I\'ve applied' }, { key: 'none', label: 'No' }] as const
</script>

<template>
  <div class="mx-auto max-w-xl px-4 pb-10 pt-6 font-sans">
    <!-- Sent, sent back, approved, paused: where it stands comes first -->
    <template v-if="page && !formOpen">
      <template v-if="approved && page.paused">
        <h1 class="h1">Your page is paused</h1>
        <p class="mt-3 text-base">Nobody new can join your trips. The people already in keep their plans, and you can still reach them there. </p>
        <p v-if="page.pausedReason" class="note mt-4">{{ page.pausedReason }}</p>
        <a v-if="support" :href="support" target="_blank" rel="noopener" class="main mt-5">Talk to a person</a>
        <NuxtLink to="/organise/earnings" class="chip mt-3">What I've earned</NuxtLink>
      </template>
      <template v-else-if="approved">
        <h1 class="h1">{{ me!.trips.length ? 'Your trips' : 'Your page is live' }}</h1>
        <p class="mt-3 text-base">Plan a day, share it with Plan it together, then open it for people to join. It all works from this phone.</p>
        <ul v-if="me!.trips.length" class="mt-4 divide-y divide-ds-line border-y border-ds-line">
          <li v-for="t in me!.trips" :key="t.code">
            <NuxtLink :to="`/g/${t.code}`" class="flex min-h-[68px] items-center justify-between gap-3">
              <span><b class="block">{{ t.title }}</b><span class="text-sm">{{ tripDayShort(t.date) }} · {{ t.taken }} of {{ t.places }} in{{ t.listed ? '' : ' · not on your page' }}</span></span>
              <span class="tag">{{ { open: 'Open to join', full: 'Full', closed: 'Closed', booked: 'Booked', paused: 'Paused' }[t.state] }}</span>
            </NuxtLink>
          </li>
        </ul>
        <NuxtLink to="/#occasions" class="main mt-5">{{ me!.trips.length ? 'Plan another trip' : 'Plan my first trip' }}</NuxtLink>
        <div class="mt-3 flex flex-wrap gap-2">
          <NuxtLink to="/organise/earnings" class="chip">What I've earned</NuxtLink>
          <NuxtLink v-if="me!.on" :to="`/o/${page.slug}`" class="chip">See my page</NuxtLink>
          <button type="button" class="chip" @click="editing = true">Change my line</button>
          <ShareButton v-if="me!.on" :url="() => `${origin()}/o/${page!.slug}`" :title="`Come along with ${page.name}`" :text="page.line ?? ''" />
        </div>
      </template>
      <template v-else-if="page.status === 'submitted'">
        <h1 class="h1">A person is reading it</h1>
        <p class="mt-3 text-base">Someone will ring you on {{ page.phone }}. You'll get an email with the answer.</p>
      </template>
      <template v-else>
        <h1 class="h1">Not this time</h1>
        <p v-if="page.note" class="note mt-4">{{ page.note }}</p>
        <p class="mt-3 text-base">If something has changed, write to us and we can open it again.</p>
        <a v-if="support" :href="support" target="_blank" rel="noopener" class="main mt-5">Talk to a person</a>
      </template>
    </template>

    <template v-else>
      <h1 class="h1">{{ approved ? 'Change your page' : page?.status === 'changes' ? 'One thing to change' : 'Take people places' }}</h1>
      <p v-if="page?.status === 'changes' && page.note" class="note mt-4">{{ page.note }}</p>
      <p v-if="!approved" class="mt-3 text-base">{{ me?.signedIn ? 'Answer six things and your page fills in as you go. A person reads it before anyone else sees it.' : 'Plan a day, share one link, and everyone who comes pays their own share here. You bring the people; I keep the list, the places and the money straight.' }}</p>

      <!-- Not signed in, or not open -->
      <p v-if="!me && !failed" class="mt-5 text-sm" role="status">One moment…</p>
      <p v-else-if="failed" class="mt-5 text-base" role="alert">I couldn't look that up. <button type="button" class="font-bold underline" @click="load">Try again</button></p>
      <p v-else-if="!me!.on" class="note mt-5">Organisers aren't open yet. Come back soon.</p>
      <template v-else-if="!me!.signedIn">
        <ol class="mt-5 list-decimal space-y-2 pl-5 text-base">
          <li>Make an account with your email.</li>
          <li>Answer six things about you.</li>
          <li>A person rings you, then your page goes live.</li>
        </ol>
        <NuxtLink v-if="me!.canStart" to="/signup?redirect=/organise" class="main mt-6">Make an account</NuxtLink>
        <p v-else class="note mt-6">New organisers are by invitation for now.</p>
        <NuxtLink to="/signin?redirect=/organise" class="chip mt-3 w-full justify-center">I have an account</NuxtLink>
      </template>
      <p v-else-if="!formOpen" class="note mt-5">This login can't start an organiser page. Ask a person and they'll help.</p>

      <form v-if="formOpen" class="mt-5" novalidate @submit.prevent="approved ? keep() : send()">
        <!-- Their page so far -->
        <div class="rounded-ds-xl bg-ds-surface-tint p-4 text-ds-ink" aria-label="Your page so far" role="group">
          <div class="flex items-center gap-3">
            <img v-if="page?.photo" :src="page.photo" alt="Your photo" width="72" height="72" class="size-[72px] flex-none rounded-ds-l object-cover">
            <span v-else class="grid size-[72px] flex-none place-items-center rounded-ds-l border-2 border-dashed border-ds-line-strong text-center text-[0.8125rem] font-bold">Your photo</span>
            <div class="min-w-0"><p class="truncate text-xl font-extrabold">{{ f.name || 'Your name' }}</p><p class="truncate text-sm">/o/{{ address }}</p></div>
          </div>
          <p class="mt-3 text-base">{{ f.line || 'Your line goes here.' }}</p>
        </div>

        <template v-if="!approved">
          <label class="fld mt-5">What should people call you?<input id="org-name" v-model="f.name" autocomplete="name" maxlength="60" required :aria-invalid="missing === 'name'"></label>
          <div class="mt-5">
            <p id="org-ph" class="lbl">A photo of you</p>
            <p class="text-sm text-ds-ink-muted">Your face, not a logo. People are deciding whether to come with you.</p>
            <label class="chip mt-2 cursor-pointer" :class="{ 'opacity-60': busy }"><input id="org-photo" type="file" accept="image/jpeg,image/png,image/webp" class="sr-only" aria-describedby="org-ph" :disabled="!!busy || f.name.trim().length < 2" @change="choose">{{ busy === 'photo' ? 'One moment…' : page?.photo ? 'Choose another photo' : 'Choose a photo' }}</label>
            <p v-if="f.name.trim().length < 2" class="mt-1 text-sm">Say your name first.</p>
          </div>
        </template>
        <label class="fld mt-5">Say what you do, in a line<textarea id="org-line" v-model="f.line" rows="3" maxlength="160" required :aria-invalid="missing === 'line'" /></label>
        <fieldset class="mt-5">
          <legend class="lbl">Who do you take out?</legend>
          <div class="mt-2 flex flex-wrap gap-2"><button v-for="(g, i) in ORGANISER_GROUPS" :id="i ? undefined : 'org-takes'" :key="g.key" type="button" class="chip" :class="{ on: f.takes.includes(g.key) }" :aria-pressed="f.takes.includes(g.key)" @click="pick(g.key)">{{ g.label }}</button></div>
        </fieldset>
        <template v-if="!approved">
          <label class="fld mt-5">A number I can ring<input id="org-phone" v-model="f.phone" type="tel" autocomplete="tel" inputmode="tel" placeholder="024 555 0142" required :aria-invalid="missing === 'phone'"></label>
          <fieldset class="mt-5">
            <legend class="lbl">Do you hold a Ghana Tourism Authority licence?</legend>
            <p class="text-sm text-ds-ink-muted">Not sure if you need one? Say no and a person will talk it through with you.</p>
            <div class="mt-2 flex flex-wrap gap-2"><button v-for="(l, i) in LICENCE" :id="i ? undefined : 'org-licence'" :key="l.key" type="button" class="chip" :class="{ on: f.licence === l.key }" :aria-pressed="f.licence === l.key" @click="f.licence = l.key">{{ l.label }}</button></div>
          </fieldset>
          <label class="mt-6 flex items-start gap-3 text-base"><input v-model="agreed" type="checkbox" class="mt-0.5 size-6 flex-none"><span>I've read the <NuxtLink to="/organiser-agreement" target="_blank" class="font-bold underline">organiser agreement</NuxtLink>, and what I can and can't see about my travellers.</span></label>
        </template>
        <p v-if="problem" class="mt-4 text-[0.9375rem] font-semibold text-ds-danger" role="alert">{{ problem }}</p>
        <button type="submit" class="main mt-5" :disabled="!!busy">{{ busy === 'send' || (busy === 'save' && approved) ? 'One moment…' : approved ? 'Save' : page?.status === 'changes' ? 'Send it again' : 'Send it in' }}</button>
        <button v-if="!approved" type="button" class="chip mt-3 w-full justify-center" :disabled="!!busy" @click="keep">Save for later</button>
        <button v-else type="button" class="chip mt-3 w-full justify-center" @click="editing = false; fill(page, null)">Leave it as it was</button>
        <p v-if="!approved" class="mt-3 text-sm text-ds-ink-muted">A person rings you first. Nothing is public until they say yes.</p>
      </form>
    </template>
  </div>
</template>

<style scoped>
.h1 { font-family: var(--theme-font-heading, inherit); font-size: 1.875rem; font-weight: 800; line-height: 1.1; letter-spacing: -0.02em; }
.main { display: flex; width: 100%; min-height: 52px; align-items: center; justify-content: center; border-radius: 999px; background: var(--ds-primary); color: #fff; font-size: 1rem; font-weight: 800; }
.chip { display: inline-flex; min-height: 2.75rem; align-items: center; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; color: var(--ds-ink); font-size: 0.875rem; font-weight: 700; }
.chip.on { border-color: var(--ds-ink); background: var(--ds-ink); color: #fff; }
.chip:focus-within { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
.lbl, .fld { font-size: 0.9375rem; font-weight: 700; }
.fld { display: flex; flex-direction: column; gap: 0.375rem; }
.fld input, .fld textarea { min-height: 52px; padding: 0.75rem 0.875rem; border: 1px solid var(--ds-line-strong); border-radius: 14px; background: #fff; color: var(--ds-ink); font-size: 1rem; font-weight: 500; }
.fld [aria-invalid="true"] { border: 2px solid var(--ds-danger); }
.note { padding: 0.875rem 1rem; border-radius: 18px; background: var(--ds-surface-tint); color: var(--ds-ink); white-space: pre-line; }
.tag { display: inline-flex; min-height: 1.75rem; flex: none; align-items: center; padding: 0 0.6875rem; border-radius: 999px; background: #e4f6f5; color: #0b4f4e; font-size: 0.8125rem; font-weight: 700; }
button:disabled { opacity: 0.6; }
a:focus-visible, button:focus-visible, input:focus-visible, textarea:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
