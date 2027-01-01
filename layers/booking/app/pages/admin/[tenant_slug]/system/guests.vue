<script setup lang="ts">
/**
 * System → Guests and data (#47, #348, D125): find what we hold for one
 * phone number or email, give the guest a copy, or forget them (anonymise,
 * never delete). Sys-admins only (server middleware refuses everyone else,
 * D27; the API checks again). The phone or email typed here never goes into
 * the address bar or the browser's history. docs/manual/19-reports-and-guest-data.md
 */
interface GuestBooking { code: string, host: string, theme: string, date: string, nights: number | null, guests: number, status: string, contactName: string, contactPhone: string | null, contactEmail: string | null, termsAcceptedAt: string | null, termsVersion: string | null, /** What they said about offers as they booked (#1331); null: not asked */ offersAgreed: boolean | null, offersAt: string | null, createdVia: string, createdAt: string, totalPesewas: number | null, organiser: boolean, live: boolean }
interface Signup { theme: string, name: string | null, phone: string | null, email: string | null, consentAt: string, consentOffers: boolean, consentWording: string | null, consentVersion: string | null, source: string | null, createdAt: string }
/** A shared trip plan they joined (#515, D231): never its link code */
interface Plan { theme: string, date: string, firstName: string, role: string, joinedAt: string, comments: number, albumItems: number, live: boolean }
/** A surprise for them (#604, D266): found by their number's keyed hash */
interface Surprise { theme: string, date: string, firstName: string, albumItems: number, live: boolean }
/** A business a scout wrote down with this number (#1139) */
interface Prospect { name: string, foundAt: string, keptUntil: string }
/** A shared plan they asked to join, or that an organiser keeps them out of (#1130) */
interface Asked { theme: string, date: string, firstName: string, waiting: boolean }
interface Found { bookings: GuestBooking[], signups: Signup[], plans: Plan[], surprises: Surprise[], prospects: Prospect[], /** Places they told us of (#1110) */ tips: number, asks: Asked[], alsoUsed: string[], incidents: number, fields: string[] }

const toast = useToast()
const q = ref('')
const asked = ref('')
const found = ref<Found | null>(null)
const busy = ref('')
const problem = (e: unknown) => {
  const err = e as { data?: { statusMessage?: string, data?: { live?: string[] } }, statusMessage?: string, message?: string }
  const live = err?.data?.data?.live
  return `${err?.data?.statusMessage ?? err?.statusMessage ?? err?.message ?? 'Something went wrong'}${live?.length ? ` (${live.join(', ')})` : ''}`
}

async function search(also?: string) {
  if (also) q.value = also
  busy.value = 'find'
  found.value = null
  try {
    found.value = await $fetch<Found>('/api/admin/guests/find', { method: 'POST', body: { q: q.value.trim() } })
    asked.value = q.value.trim()
  }
  catch (e) {
    toast.add({ title: 'Not found', description: problem(e), color: 'error' })
  }
  finally {
    busy.value = ''
  }
}
const live = computed(() => (found.value?.bookings ?? []).filter(b => b.live))
const livePlans = computed(() => (found.value?.plans ?? []).filter(p => p.live))
const liveSurprises = computed(() => (found.value?.surprises ?? []).filter(p => p.live))
/** Photos and clips they added to their trips' albums: forgetting destroys them (#589, D259) */
const albumItems = computed(() => [...(found.value?.plans ?? []), ...(found.value?.surprises ?? [])].reduce((n, p) => n + p.albumItems, 0))
/** A business a scout found is cleared in System → Scouts, so there is no guest to forget when that is all there is (#1139) */
const guestThere = computed(() => !!found.value && found.value.bookings.length + found.value.signups.length + found.value.plans.length + found.value.surprises.length + found.value.tips > 0)
const nothing = computed(() => !!found.value && !found.value.bookings.length && !found.value.signups.length && !found.value.plans.length && !found.value.surprises.length && !found.value.prospects.length && !found.value.tips && !found.value.asks.length)

// Archived organisation files (#494, D190): a partner or host's documents, destroyed for good on request
interface ArchivedFile { id: string, name: string, type: string, size: number, archivedAt: string, uses: string[] }
const orgSlug = ref('')
const askedSlug = ref('')
const archived = ref<{ organization: string, files: ArchivedFile[], destroyed: number } | null>(null)
const toDestroy = ref<ArchivedFile | null>(null)
const typedDestroy = ref('')
async function lookUpFiles() {
  busy.value = 'files'
  archived.value = null
  try {
    const slug = orgSlug.value.trim().toLowerCase()
    archived.value = await $fetch('/api/admin/files/archived', { query: { slug } })
    askedSlug.value = slug
  }
  catch (e) {
    toast.add({ title: 'Not found', description: problem(e), color: 'error' })
  }
  finally {
    busy.value = ''
  }
}
async function destroyFile() {
  const f = toDestroy.value
  if (!f) return
  busy.value = 'destroy'
  try {
    await $fetch('/api/admin/files/destroy', { method: 'POST', body: { slug: askedSlug.value, id: f.id, expectName: f.name } })
    toast.add({ title: 'File destroyed', description: 'The stored copy is gone and its name is cleared.' })
    toDestroy.value = null
    orgSlug.value = askedSlug.value
    await lookUpFiles()
  }
  catch (e) {
    toast.add({ title: 'Not destroyed', description: problem(e), color: 'error' })
  }
  finally {
    busy.value = ''
  }
}

async function exportCopy() {
  busy.value = 'export'
  try {
    const data = await $fetch('/api/admin/guests/export', { method: 'POST', body: { q: asked.value } })
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `Guest data ${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
    toast.add({ title: 'Copy downloaded', description: 'Send it to the guest yourself; it holds their details.' })
  }
  catch (e) {
    toast.add({ title: 'No copy made', description: problem(e), color: 'error' })
  }
  finally {
    busy.value = ''
  }
}

// The monthly retention job (#433, D134): what it would forget now, counts only
const retention = ref<{ cutoff: string, months: number, forgotten: number } | null>(null)
async function countRetention() {
  try { retention.value = await $fetch('/api/admin/guests/retention') }
  catch { /* the line just doesn't show */ }
}
onMounted(countRetention)

const confirming = ref(false)
// Other numbers and emails on the bookings and sign-ups just forgotten: search them too
const leftover = ref<string[]>([])
const typed = ref('')
async function forget() {
  busy.value = 'forget'
  try {
    const r = await $fetch<{ bookings: string[], signups: number, plans: number, surprises: number, albumItems: number, alsoUsed: string[] }>('/api/admin/guests/forget', { method: 'POST', body: { q: asked.value, expect: { bookings: found.value!.bookings.length, signups: found.value!.signups.length, plans: found.value!.plans.length, surprises: found.value!.surprises.length, asks: found.value!.asks.length, albumItems: albumItems.value } } })
    toast.add({ title: 'Forgotten', description: `${r.bookings.length} bookings, ${r.signups} sign-ups and ${r.plans} shared plans${r.surprises ? ` (and ${r.surprises} ${r.surprises === 1 ? 'surprise' : 'surprises'} for them)` : ''} no longer carry this${r.albumItems ? `, and the ${r.albumItems === 1 ? 'photo or clip' : `${r.albumItems} photos and clips`} they added to albums ${r.albumItems === 1 ? 'is' : 'are'} destroyed` : ''}.${r.alsoUsed.length ? ` They also used ${r.alsoUsed.join(', ')}: search that too.` : ''}` })
    leftover.value = r.alsoUsed
    confirming.value = false
    found.value = null
    q.value = ''
    asked.value = ''
  }
  catch (e) {
    toast.add({ title: 'Not forgotten', description: problem(e), color: 'error' })
  }
  finally {
    busy.value = ''
  }
}
</script>

<template>
  <div class="space-y-6 p-4">
    <div class="space-y-1">
      <h1 class="text-xl font-semibold text-highlighted">
        Guests and data
      </h1>
      <p class="max-w-3xl text-sm text-muted">
        When a guest asks what we hold about them, or asks to be forgotten. Search each phone number and email they booked or signed up with. Forgetting clears their name, phone and email from what that search finds, and keeps the bookings, payments and partner records without them.
      </p>
      <p v-if="retention" class="max-w-3xl text-sm text-muted">
        Kept for {{ retention.months }} months: on the 1st of each month, guests whose last trip and last sign-up were before {{ retention.cutoff }} are forgotten the same way, unless they booked or signed up again. What was given before the months last changed keeps the months it was given under. {{ retention.forgotten ? `${retention.forgotten} ${retention.forgotten === 1 ? 'guest is' : 'guests are'} that old now.` : 'Nobody is that old yet.' }}
      </p>
    </div>

    <form class="flex flex-wrap items-end gap-2" @submit.prevent="search()">
      <UFormField label="Phone number or email" name="guest">
        <UInput v-model="q" autocomplete="off" class="w-72" placeholder="024 123 4567 or name@example.com" />
      </UFormField>
      <UButton type="submit" label="Find" icon="i-lucide-search" :loading="busy === 'find'" :disabled="q.trim().length < 5" />
    </form>

    <p v-if="leftover.length" class="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
      They also used
      <template v-for="(x, i) in leftover" :key="x">
        <button type="button" class="font-medium underline" @click="search(x); leftover = leftover.filter(y => y !== x)">{{ x }}</button>{{ i < leftover.length - 1 ? ', ' : '' }}
      </template>: search each and forget it too.
    </p>

    <p v-if="nothing" class="rounded-lg border border-default p-4 text-sm text-muted">
      Nothing matches that phone number or email.
    </p>

    <template v-if="found && !nothing">
      <section class="space-y-2">
        <h2 class="text-sm font-semibold text-highlighted">
          Bookings ({{ found.bookings.length }})
        </h2>
        <ul v-if="found.bookings.length" class="divide-y divide-default rounded-lg border border-default text-sm">
          <li v-for="b in found.bookings" :key="b.code" class="flex flex-wrap justify-between gap-2 p-3">
            <span class="min-w-0">
              <span class="font-medium text-highlighted">{{ b.code }}</span> · {{ b.host }} · {{ b.theme }} · {{ b.date }} · {{ b.status }}<span v-if="b.live" class="font-medium text-warning"> · still to come</span>
              <span class="block text-xs text-muted">{{ b.organiser ? `${b.contactName} · ${b.contactPhone ?? ''} ${b.contactEmail ?? ''} · terms agreed ${b.termsAcceptedAt ? `${b.termsAcceptedAt.slice(0, 10)}, ${b.termsVersion ?? 'version not recorded'}` : 'not yet'}${b.offersAgreed == null ? '' : ` · ${b.offersAgreed ? 'yes' : 'no'} to offers ${b.offersAt?.slice(0, 10) ?? ''}`}` : 'As a payer on someone else\'s booking: only their own payer details and payments are theirs' }}</span>
            </span>
          </li>
        </ul>
      </section>
      <section class="space-y-2">
        <h2 class="text-sm font-semibold text-highlighted">
          Interest sign-ups and consent ({{ found.signups.length }})
        </h2>
        <ul v-if="found.signups.length" class="divide-y divide-default rounded-lg border border-default text-sm">
          <li v-for="s in found.signups" :key="s.theme + s.createdAt" class="p-3">
            <span class="font-medium text-highlighted">{{ s.theme }}</span> · agreed to be contacted {{ s.consentAt.slice(0, 10) }}{{ s.consentOffers ? ', and to offers' : '' }}<span v-if="s.source"> · from {{ s.source }}</span>
            <span class="block text-xs text-muted">{{ s.consentWording ? `“${s.consentWording.replace(/\n/g, ' ')}” · ${s.consentVersion}` : 'Words not recorded (made before wording versions were kept)' }}</span>
          </li>
        </ul>
      </section>
      <section class="space-y-2">
        <h2 class="text-sm font-semibold text-highlighted">
          Shared trip plans ({{ found.plans.length }})
        </h2>
        <ul v-if="found.plans.length" class="divide-y divide-default rounded-lg border border-default text-sm">
          <li v-for="p in found.plans" :key="p.theme + p.joinedAt" class="p-3">
            <span class="font-medium text-highlighted">{{ p.theme }}</span> · {{ p.date }} · as {{ p.firstName }}, {{ p.role === 'organiser' ? 'an organiser' : 'a member' }}<span v-if="p.live" class="font-medium text-warning"> · still to come</span>
            <span class="block text-xs text-muted">Joined {{ p.joinedAt.slice(0, 10) }} · {{ p.comments }} {{ p.comments === 1 ? 'comment' : 'comments' }} · {{ p.albumItems }} {{ p.albumItems === 1 ? 'photo or clip' : 'photos and clips' }} in the album</span>
          </li>
        </ul>
        <p v-else class="text-xs text-muted">Found by phone number only: members give no email.</p>
      </section>
      <section v-if="found.surprises.length" class="space-y-2">
        <h2 class="text-sm font-semibold text-highlighted">
          Surprises for them ({{ found.surprises.length }})
        </h2>
        <ul class="divide-y divide-default rounded-lg border border-default text-sm">
          <li v-for="p in found.surprises" :key="p.theme + p.date" class="p-3">
            <span class="font-medium text-highlighted">{{ p.theme }}</span> · {{ p.date }} · for {{ p.firstName }}, the guest of honour<span v-if="p.live" class="font-medium text-warning"> · still to come</span>
            <span class="block text-xs text-muted">The organisers gave their number, kept only as a keyed hash · {{ p.albumItems }} {{ p.albumItems === 1 ? 'photo or clip' : 'photos and clips' }} in the album</span>
          </li>
        </ul>
      </section>
      <p v-if="found.prospects.length" class="text-sm">
        A scout wrote this number down for {{ found.prospects.map(p => `${p.name} (found ${p.foundAt.slice(0, 10)}, kept until ${p.keptUntil})`).join(', ') }}. It is in their copy. To delete it, <ULink :to="`/admin/${useRoute().params.tenant_slug}/system/scouts`" class="underline">clear it in System → Scouts</ULink>: forgetting a guest doesn't.
      </p>
      <p v-if="found.tips" class="text-sm">
        They told us of {{ found.tips === 1 ? 'a place' : `${found.tips} places` }}. It is in their copy. Forgetting takes their number off, and a reward they haven't been given yet lapses.
      </p>
      <section v-if="found.asks.length" class="space-y-2">
        <h2 class="text-sm font-semibold text-highlighted">
          Plans they asked to join ({{ found.asks.length }})
        </h2>
        <ul class="divide-y divide-default rounded-lg border border-default text-sm">
          <li v-for="(p, i) in found.asks" :key="i" class="p-3">
            <span class="font-medium text-highlighted">{{ p.theme }}</span> · {{ p.date }} · as {{ p.firstName }}
            <span class="block text-xs text-muted">{{ p.waiting ? 'Waiting for an organiser. Forgetting takes the request away.' : 'An organiser said no, or took them out. Before the trip, forgetting leaves only the number\'s keyed hash, so the no still holds.' }}</span>
          </li>
        </ul>
      </section>
      <p v-if="found.alsoUsed.length" class="text-sm text-muted">
        Their bookings and sign-ups also carry {{ found.alsoUsed.join(', ') }}. Forgetting clears those on what this search found; search each too, for bookings or sign-ups that carry only that.
      </p>
      <div class="flex flex-wrap gap-2">
        <UButton label="Download their copy" icon="i-lucide-download" color="neutral" variant="outline" :loading="busy === 'export'" @click="exportCopy" />
        <UButton v-if="guestThere" label="Forget this guest" icon="i-lucide-eraser" color="error" variant="soft" :disabled="live.length > 0 || livePlans.length > 0 || liveSurprises.length > 0" @click="typed = ''; confirming = true" />
        <span v-if="live.length" class="self-center text-xs text-muted">A booking is still to come or has a refund on its way ({{ live.map(b => b.code).join(', ') }}): forget them after the trip, or once it is cancelled and refunded.</span>
        <span v-else-if="livePlans.length" class="self-center text-xs text-muted">A shared trip plan they are in is still to come: forget them after the trip. Before it, they can tap Leave this plan, which removes their name, number, comments and wishes at once.</span>
        <span v-else-if="liveSurprises.length" class="self-center text-xs text-muted">A surprise for them is still to come: forget them after the trip, or the organisers can turn the surprise off.</span>
      </div>
    </template>

    <section class="space-y-2 border-t border-default pt-4">
      <h2 class="text-sm font-semibold text-highlighted">
        Archived files
      </h2>
      <p class="max-w-3xl text-sm text-muted">
        When a partner or host asks for their documents to be erased. Removing a file from an organisation's Files list only archives it. Here a file is destroyed: the stored copy is deleted and its name cleared. It can't be undone, and a file a current check, licence, agreement or product still points at can't be destroyed.
      </p>
      <form class="flex flex-wrap items-end gap-2" @submit.prevent="lookUpFiles()">
        <UFormField label="Organisation address" name="org">
          <UInput v-model="orgSlug" autocomplete="off" class="w-64" placeholder="dodi-world" />
        </UFormField>
        <UButton type="submit" label="Show archived files" icon="i-lucide-search" color="neutral" variant="outline" :loading="busy === 'files'" :disabled="!orgSlug.trim()" />
      </form>
      <template v-if="archived">
        <p v-if="!archived.files.length" class="rounded-lg border border-default p-4 text-sm text-muted">
          {{ archived.organization }} has no archived files{{ archived.destroyed ? `; ${archived.destroyed} already destroyed` : '' }}.
        </p>
        <ul v-else class="divide-y divide-default rounded-lg border border-default text-sm">
          <li v-for="f in archived.files" :key="f.id" class="flex flex-wrap items-center justify-between gap-2 p-3">
            <span class="min-w-0">
              <span class="font-medium text-highlighted">{{ f.name }}</span> · {{ Math.max(1, Math.round(f.size / 1024)) }} KB · archived {{ f.archivedAt.slice(0, 10) }}
              <span v-if="f.uses.length" class="block text-xs text-warning">Still in use: {{ f.uses.join('; ') }}</span>
            </span>
            <UButton label="Destroy" icon="i-lucide-trash-2" color="error" variant="soft" :disabled="f.uses.length > 0" @click="typedDestroy = ''; toDestroy = f" />
          </li>
        </ul>
      </template>
    </section>

    <!-- How long everything is kept (#664, D282) -->
    <AdminRuleSettings group="retention" @saved="countRetention" />

    <UModal :open="!!toDestroy" title="Destroy this file for good?" description="This can't be undone." @update:open="v => { if (!v) toDestroy = null }">
      <template #body>
        <p class="mb-2 text-sm">
          The stored copy of <strong>{{ toDestroy?.name }}</strong> is deleted and its name is cleared. Nothing can bring it back. Only do this when the owner asked for it or the law requires it.
        </p>
        <UFormField label="Type DESTROY to go ahead" name="typedDestroy">
          <UInput v-model="typedDestroy" autocomplete="off" class="w-40" />
        </UFormField>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Keep" color="neutral" variant="ghost" @click="toDestroy = null" />
          <UButton label="Destroy" color="error" :disabled="typedDestroy.trim().toUpperCase() !== 'DESTROY'" :loading="busy === 'destroy'" @click="destroyFile" />
        </div>
      </template>
    </UModal>

    <UModal v-model:open="confirming" title="Forget this guest?" description="This can't be undone.">
      <template #body>
        <p class="mb-2 text-sm">
          Their name, phone number and email are cleared from {{ found?.bookings.length }} {{ found?.bookings.length === 1 ? 'booking' : 'bookings' }} and {{ found?.signups.length }} {{ found?.signups.length === 1 ? 'sign-up' : 'sign-ups' }}<template v-if="found?.plans.length">, and from {{ found.plans.length }} shared {{ found.plans.length === 1 ? 'plan' : 'plans' }}, where they become "Guest", their comments are emptied and the wishes they wrote taken out</template><template v-if="found?.surprises.length">; {{ found.surprises.length === 1 ? 'the surprise' : 'the surprises' }} for them {{ found.surprises.length === 1 ? 'is' : 'are' }} cleared from {{ found.surprises.length === 1 ? 'its plan' : 'their plans' }} (their first name, the organisers' words and their number's hash), as when organisers turn it off</template><template v-if="albumItems">. The {{ albumItems }} {{ albumItems === 1 ? 'photo or clip' : 'photos and clips' }} they added to their trips' albums {{ albumItems === 1 ? 'is' : 'are' }} destroyed for good, for everyone in the group</template>.<template v-if="found?.incidents"> What our team typed about {{ found.incidents === 1 ? 'the incident' : `the ${found.incidents} incidents` }} on their trips is cleared; the kind, the day and whose doing it was stay.</template> Others who paid a share of their bookings keep their own details. The bookings, payments and what partners are owed stay, as the law requires, without them. Download their copy first if they asked for one.
        </p>
        <UFormField label="Type FORGET to go ahead" name="typed">
          <UInput v-model="typed" autocomplete="off" class="w-40" />
        </UFormField>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Keep" color="neutral" variant="ghost" @click="confirming = false" />
          <UButton label="Forget" color="error" :disabled="typed.trim().toUpperCase() !== 'FORGET'" :loading="busy === 'forget'" @click="forget" />
        </div>
      </template>
    </UModal>
  </div>
</template>
