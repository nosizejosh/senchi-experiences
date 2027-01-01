<script setup lang="ts">
/**
 * System → Organisations: businesses that signed themselves up (#68, D291).
 * Read each application and approve it with every check ticked, send it back
 * with a note, or decline it. docs/manual/02-organisations.md
 */
import type { VehicleType } from '../../../catalogue/shared/utils/fleet'
import { REACH_WORDS, APPLICATION_WORDS, APPROVAL_CHECKS, KIND_WORDS, BUSINESS_WORDS, LICENCE_WORDS, type ApplicationFields, type ApplicationStatus } from '../../../shared/shared/utils/orgApplication'

interface Row extends ApplicationFields { id: string, name: string, slug: string, status: ApplicationStatus, signedUpAt: string, submittedAt: string | null, decisionNote: string | null, licenceFile: string | null, photo: string | null, takes: string[], fleet: { types: VehicleType[], dayFuel: string, cars: FleetCarData[] } | null }

const emit = defineEmits<{ decided: [] }>()
const toast = useToast()
const { data, error, refresh } = await useFetch<{ applications: Row[], hosts: { id: string, name: string }[] }>('/api/admin/organizations/applications', { default: () => ({ applications: [], hosts: [] }) })
const waiting = computed(() => data.value.applications.filter(a => a.status === 'submitted'))
const others = computed(() => data.value.applications.filter(a => a.status !== 'submitted'))
const showOthers = ref(false)
const day = (iso: string | null) => iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : ''

type Action = 'approve' | 'changes' | 'decline'
const deciding = ref<{ row: Row, action: Action } | null>(null)
const note = ref('')
const checks = reactive<Record<string, boolean>>({})
const busy = ref(false)
const problem = ref('')
// A guide, cook or maker works with a host 82Brands picks (#138)
const isCreator = computed(() => deciding.value?.row.kind === 'creator')
/** A tour organiser becomes neither host nor partner (#892, D415): approving opens their page */
const isOrganiser = computed(() => deciding.value?.row.kind === 'organiser')
/** Somebody with cars becomes 82Brands' own partner, and their cars get the same yes (#1120, D530) */
const isCars = computed(() => deciding.value?.row.kind === 'rides')
const hostId = ref<string>()
const partnerType = ref('other')
const TYPE_ITEMS = [{ value: 'other', label: 'Something else: a guide, maker or storyteller' }, { value: 'cook', label: 'Cook' }, { value: 'driver', label: 'Driver' }]
const reopening = computed(() => deciding.value?.row.status === 'declined')
const TITLE: Record<Action, string> = { approve: 'Make them a host?', changes: 'Send it back?', decline: 'Decline it?' }
const BUTTON: Record<Action, string> = { approve: 'Approve', changes: 'Send it back', decline: 'Decline' }
function start(row: Row, action: Action) {
  note.value = ''
  problem.value = ''
  for (const c of APPROVAL_CHECKS) checks[c.key] = false
  hostId.value = data.value.hosts.length === 1 ? data.value.hosts[0]!.id : undefined
  partnerType.value = 'other'
  deciding.value = { row, action }
}
const ready = computed(() => deciding.value?.action === 'approve' ? APPROVAL_CHECKS.every(c => checks[c.key]) && (!isCreator.value || !!hostId.value) : note.value.trim().length >= 10)
async function decide() {
  const d = deciding.value!
  busy.value = true
  problem.value = ''
  try {
    await $fetch(`/api/admin/organizations/${d.row.id}/application`, { method: 'POST', body: d.action === 'approve' ? { action: 'approve', readAt: d.row.submittedAt, checks: { ...checks }, ...(isCreator.value ? { hostId: hostId.value, partnerType: partnerType.value } : {}), ...(isCars.value ? { cars: d.row.fleet!.cars.map(c => ({ id: c.id, seenAt: c.seenAt })) } : {}), ...(note.value.trim() ? { note: note.value.trim() } : {}) } : { action: d.action, readAt: d.row.submittedAt, note: note.value.trim() } })
    toast.add({ title: d.action === 'approve' ? d.row.kind === 'organiser' ? `${d.row.name}'s page is live` : `${d.row.name} is now a ${d.row.kind === 'host' ? 'host' : 'partner'}` : d.action === 'changes' ? `Sent back to ${d.row.name}` : `${d.row.name} declined`, description: 'Their owners and admins are emailed.', color: 'success' })
    deciding.value = null
    await refresh()
    emit('decided')
  }
  catch (caught) {
    const e = asApiError(caught)
    problem.value = e?.data?.message ?? e?.data?.statusMessage ?? e?.message ?? 'Could not save. Try again.'
  }
  finally {
    busy.value = false
  }
}

// They asked us to remove what we hold (#729): a one-way door, so their web address is typed
const removing = ref<Row | null>(null)
const typed = ref('')
function startRemove(row: Row) {
  typed.value = ''
  problem.value = ''
  removing.value = row
}
async function remove() {
  const row = removing.value!
  busy.value = true
  problem.value = ''
  try {
    const r = await $fetch<{ files: number, accounts: number, kept: string[] }>(`/api/admin/organizations/${row.id}/remove-application`, { method: 'POST', body: { confirmSlug: typed.value.trim() } })
    toast.add({ title: 'Their details are removed', description: [`${r.files} ${r.files === 1 ? 'file' : 'files'}`, `${r.accounts} ${r.accounts === 1 ? 'account' : 'accounts'}`].join(' and ') + ' deleted.' + (r.kept.length ? ` ${r.kept.length} kept: ${r.kept.join(', ')}.` : ''), color: 'success' })
    removing.value = null
    await refresh()
    emit('decided')
  }
  catch (caught) {
    const e = asApiError(caught)
    problem.value = e?.data?.message ?? e?.data?.statusMessage ?? e?.message ?? 'Could not remove them. Try again.'
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <UCard v-if="data.applications.length || error">
    <template #header>
      <h3 class="font-semibold">
        Applications
      </h3>
      <p class="text-sm text-muted">
        Businesses and tour organisers that signed themselves up. None can sell or take people until you approve it.
      </p>
    </template>
    <p v-if="error" class="text-sm text-error">
      Could not load the applications. Reload the page to try again.
    </p>
    <p v-else-if="!waiting.length" class="text-sm text-muted">
      Nothing is waiting for you.
    </p>
    <ul v-else class="divide-y divide-default" aria-label="Applications to decide">
      <li v-for="a in waiting" :key="a.id" class="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
        <img v-if="a.photo" :src="a.photo" :alt="`Photo of ${a.name}`" width="96" height="96" class="size-24 rounded-lg object-cover">
        <div>
          <p class="font-medium text-highlighted">
            {{ a.name }} <span class="font-mono text-xs text-muted">/{{ a.slug }}</span>
          </p>
          <p class="text-xs text-muted">
            Sent {{ day(a.submittedAt) }}
          </p>
        </div>
        <p v-if="a.about" class="max-w-prose whitespace-pre-line text-sm">
          {{ a.about }}
        </p>
        <dl class="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]">
          <dt class="text-muted">{{ a.kind === 'organiser' ? 'Applies for' : 'Sells' }}</dt><dd>{{ KIND_WORDS[a.kind].label }}</dd>
          <template v-if="a.kind === 'organiser'"><dt class="text-muted">Takes out</dt><dd>{{ organiserGroupWords(a.takes).join(', ') }}</dd></template>
          <template v-if="a.area"><dt class="text-muted">{{ a.kind === 'rides' ? 'Keeps them' : 'Where' }}</dt><dd>{{ a.area }}</dd></template>
          <template v-if="a.kind === 'rides'"><dt class="text-muted">Goes</dt><dd>{{ a.reach ? REACH_WORDS[a.reach] : '' }}, from {{ a.homeArea }}</dd></template>
          <dt class="text-muted">Business</dt><dd>{{ a.businessType ? BUSINESS_WORDS[a.businessType] : '' }}<template v-if="a.registrationNumber">, {{ a.registrationNumber }}</template></dd>
          <dt v-if="a.kind !== 'rides'" class="text-muted">Tourism licence</dt>
          <dd v-if="a.kind !== 'rides'">{{ a.licence ? LICENCE_WORDS[a.licence] : '' }}<template v-if="a.licenceFileId">: <a :href="`/api/org/files/${a.licenceFileId}?slug=${a.slug}`" target="_blank" rel="noopener" class="font-medium text-primary underline">{{ a.licenceFile }}</a></template></dd>
          <dt class="text-muted">Talk to</dt><dd>{{ a.contactName }}, <a :href="`tel:${a.contactPhone}`" class="text-primary underline">{{ a.contactPhone }}</a></dd>
        </dl>
        <!-- All of it on one screen (#1120): each car and its price, then whatever papers are in -->
        <template v-if="a.fleet">
          <section class="flex flex-col gap-1" :aria-label="`${a.name}'s cars`">
            <h4 class="font-medium text-highlighted">
              {{ a.fleet.cars.length === 1 ? '1 car' : `${a.fleet.cars.length} cars` }}
            </h4>
            <FleetCarsToRead :cars="a.fleet.cars" :types="a.fleet.types" :day-fuel="a.fleet.dayFuel" />
          </section>
        </template>
        <div class="flex flex-wrap gap-2">
          <UButton label="Approve" size="sm" @click="start(a, 'approve')" />
          <UButton label="Send back" size="sm" color="neutral" variant="outline" @click="start(a, 'changes')" />
          <UButton label="Decline" size="sm" color="neutral" variant="ghost" @click="start(a, 'decline')" />
        </div>
        <!-- After the answer's buttons: thirty cars have sixty papers, and none stops a yes -->
        <FleetPapersToCheck v-if="a.fleet" :cars="a.fleet.cars" @answered="refresh()" />
      </li>
    </ul>
    <div v-if="others.length" class="mt-4 border-t border-default pt-3">
      <UButton :label="showOthers ? 'Hide the rest' : `Show ${others.length} not waiting for you`" size="sm" color="neutral" variant="ghost" @click="showOthers = !showOthers" />
      <ul v-if="showOthers" class="mt-2 divide-y divide-default text-sm">
        <li v-for="a in others" :key="a.id" class="flex flex-wrap items-center justify-between gap-2 py-2">
          <span>{{ a.name }} <span class="font-mono text-xs text-muted">/{{ a.slug }}</span> <span class="text-xs text-muted">signed up {{ day(a.signedUpAt) }}</span></span>
          <span class="flex flex-wrap items-center gap-2">
            <UBadge :color="APPLICATION_WORDS[a.status].color" variant="subtle" :label="APPLICATION_WORDS[a.status].label" />
            <UButton v-if="a.status === 'declined'" label="Open it again" size="xs" color="neutral" variant="outline" @click="start(a, 'changes')" />
            <UButton label="Remove their details" :aria-label="`Remove ${a.name}'s details`" size="xs" color="error" variant="ghost" @click="startRemove(a)" />
          </span>
        </li>
      </ul>
    </div>

    <UModal :open="!!deciding" :title="deciding ? reopening ? 'Open it again?' : deciding.action === 'approve' && (isCreator || isCars) ? 'Make them a partner?' : deciding.action === 'approve' && isOrganiser ? 'Let them organise trips?' : TITLE[deciding.action] : ''" :description="deciding?.row.name" @update:open="v => { if (!v) deciding = null }">
      <template #body>
        <div class="flex flex-col gap-4">
          <template v-if="deciding?.action === 'approve'">
            <p class="text-sm">
              {{ isCars ? `They become 82Brands' own partner, and ${deciding!.row.fleet?.cars.length === 1 ? 'their car gets' : `their ${deciding!.row.fleet?.cars.length} cars get`} your yes as you read them here. Each can go only once its papers are checked: here, or later in System → Cars for hire.` : isOrganiser ? 'Their page opens straight away, and they can open trips for anyone with the link to join. Every traveller pays their own share here. They become neither a host nor a partner, and see no net rates. Ring them and see their ID first: their page says you have.' : isCreator ? 'They write experiences and send them to the host you choose. It reads each one and tries it before guests can book, and they\'re paid from its payout list.' : 'They can publish what they sell straight away. 82Brands takes their guests\' money and pays them for their own stays and experiences: from the payout list once it is on for them (System → Hosts\' payouts), by hand until then. Agree the terms before you approve.' }}
            </p>
            <template v-if="isCreator">
              <UFormField label="The host they'll work with" name="host">
                <USelect v-model="hostId" :items="data.hosts.map(h => ({ value: h.id, label: h.name }))" placeholder="Choose a host" class="w-full" />
              </UFormField>
              <UFormField label="What they are" name="partner-type">
                <USelect v-model="partnerType" :items="TYPE_ITEMS" class="w-full" />
              </UFormField>
            </template>
            <UCheckbox v-for="c in APPROVAL_CHECKS" :key="c.key" v-model="checks[c.key]" :name="`check-${c.key}`" :label="isCars ? c.rides : isOrganiser ? c.organiser : isCreator ? c.creator : c.host" />
          </template>
          <UFormField :label="deciding?.action === 'approve' ? 'A note to them (optional)' : deciding?.action === 'changes' ? 'What do you need from them?' : 'Why?'" name="decision-note" help="They read this in the back office and by email.">
            <UTextarea v-model="note" :rows="3" maxlength="1000" class="w-full" />
          </UFormField>
          <p v-if="problem" class="text-sm text-error" role="alert">
            {{ problem }}
          </p>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Not yet" color="neutral" variant="ghost" @click="deciding = null" />
          <UButton :label="deciding ? reopening ? 'Open it again' : BUTTON[deciding.action] : ''" :color="deciding?.action === 'decline' ? 'error' : 'primary'" :disabled="!ready" :loading="busy" @click="decide" />
        </div>
      </template>
    </UModal>

    <UModal :open="!!removing" title="Remove their details?" :description="removing?.name" @update:open="v => { if (!v) removing = null }">
      <template #body>
        <div class="flex flex-col gap-4 text-sm">
          <p>
            Only when they ask us to. This deletes their application, their files, the business and each account that belongs to nothing else. It can't be undone.
          </p>
          <p class="text-muted">
            The audit log keeps that it was done, by number, without their name. Emails about them stay in our mailbox: delete those by hand.
          </p>
          <UFormField :label="`Type ${removing?.slug} to confirm`" name="confirm-address">
            <UInput v-model="typed" autocomplete="off" autocapitalize="none" spellcheck="false" class="w-full" />
          </UFormField>
          <p v-if="problem" class="text-error" role="alert">
            {{ problem }}
          </p>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Keep them" color="neutral" variant="ghost" @click="removing = null" />
          <UButton label="Remove for good" color="error" :disabled="typed.trim().toLowerCase() !== removing?.slug" :loading="busy" @click="remove" />
        </div>
      </template>
    </UModal>
  </UCard>
</template>
