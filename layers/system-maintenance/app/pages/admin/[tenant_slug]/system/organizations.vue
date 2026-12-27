<script setup lang="ts">
/**
 * System → Organisations (D24, D25): every business on the platform, what it
 * is (platform, host, partner), how it joined, and host requests to decide.
 * 82Brands also adds hosts and partners here and invites their owner, and
 * decides the applications of businesses that signed themselves up (#68, D291).
 */
interface OrgRow {
  id: string
  name: string
  slug: string
  isPlatform: boolean
  isHost: boolean
  isPartner: boolean
  joinedAs: string
  joinedVia: string
  joinedAt: string
  hostSince: string | null
  partnerSince: string | null
  members: number
  pendingHostRequest: { id: string, createdAt: string } | null
}

const toast = useToast()
/** An approval adds an organiser to their list */
const organisersSeen = ref(0)
const { data: orgs, refresh, pending } = await useFetch<OrgRow[]>('/api/admin/organizations', { default: () => [] })

const fmt = (d?: string | null) => d ? new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—'
const viaLabel: Record<string, string> = { bootstrap: 'platform set-up', platform: 'added by 82Brands', self_signup: 'self sign-up' }
const errMsg = (e: any) => e?.data?.message || e?.data?.statusMessage || e?.message || 'Something went wrong'

const pendingCount = computed(() => orgs.value.filter(o => o.pendingHostRequest).length)

// ── New host or partner ──────────────────────────────────────────────────────
const form = reactive({ name: '', slug: '', kind: 'partner' as 'host' | 'partner', ownerEmail: '' })
const creating = ref(false)
watch(() => form.name, (v) => {
  form.slug = v.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48)
})
async function createOrg() {
  creating.value = true
  try {
    const res = await $fetch<{ invited: boolean }>('/api/admin/organizations', {
      method: 'POST',
      body: { name: form.name, slug: form.slug, kind: form.kind, ownerEmail: form.ownerEmail || undefined }
    })
    toast.add({
      title: `${form.name} added as a ${form.kind}`,
      description: res.invited ? `Invitation sent to ${form.ownerEmail}.` : 'No owner invited yet: invite one from its Members page.',
      color: 'success'
    })
    Object.assign(form, { name: '', slug: '', ownerEmail: '' })
    await refresh()
  } catch (e) {
    toast.add({ title: 'Could not add it', description: errMsg(e), color: 'error' })
  } finally {
    creating.value = false
  }
}

// ── Decide host requests / set kinds ─────────────────────────────────────────
const busy = ref<string | null>(null)
async function decide(o: OrgRow, action: 'approve' | 'decline') {
  busy.value = o.id
  try {
    await $fetch(`/api/admin/organizations/${o.id}/kinds`, { method: 'POST', body: { action, requestId: o.pendingHostRequest!.id } })
    toast.add({ title: action === 'approve' ? `${o.name} is now a host` : `Request from ${o.name} declined`, color: 'success' })
    await refresh()
  } catch (e) {
    toast.add({ title: 'Could not update', description: errMsg(e), color: 'error' })
  } finally {
    busy.value = null
  }
}
async function toggle(o: OrgRow, kind: 'isHost' | 'isPartner') {
  busy.value = o.id
  try {
    await $fetch(`/api/admin/organizations/${o.id}/kinds`, { method: 'POST', body: { action: 'set', [kind]: !o[kind] } })
    await refresh()
  } catch (e) {
    toast.add({ title: 'Could not update', description: errMsg(e), color: 'error' })
  } finally {
    busy.value = null
  }
}
</script>

<template>
  <div>
    <div class="p-4 pb-16 space-y-6 max-w-5xl">
      <UAlert
        v-if="pendingCount"
        icon="i-lucide-bell"
        color="warning"
        variant="subtle"
        :title="`${pendingCount} host request${pendingCount > 1 ? 's' : ''} waiting`"
        description="Partners asking to list their own stays and packages. Approve or decline below."
      />

      <AdminOrgApplications @decided="() => { refresh(); organisersSeen++ }" />

      <!-- Tour organisers (#892, D415): approved here, neither host nor partner -->
      <AdminOrganisers :key="organisersSeen" />

      <UCard>
        <template #header>
          <div class="flex items-center justify-between">
            <h3 class="font-semibold">Organisations</h3>
            <UButton icon="i-lucide-refresh-cw" variant="ghost" :loading="pending" aria-label="Refresh" @click="() => refresh()" />
          </div>
        </template>
        <div class="overflow-x-auto" tabindex="0" role="region" aria-label="Table, scrolls sideways">
          <table class="w-full text-sm">
            <thead class="text-left text-muted">
              <tr>
                <th class="py-1 pr-3">Organisation</th>
                <th class="pr-3">Kind</th>
                <th class="pr-3">Joined as</th>
                <th class="pr-3">Members</th>
                <th class="pr-3">Host request</th>
                <th />
              </tr>
            </thead>
            <tbody>
              <tr v-for="o in orgs" :key="o.id" class="border-t border-default align-top">
                <td class="py-2 pr-3">
                  <div class="font-medium">{{ o.name }}</div>
                  <div class="text-muted font-mono text-xs">/{{ o.slug }}</div>
                </td>
                <td class="py-2 pr-3">
                  <div class="flex flex-wrap gap-1">
                    <UBadge v-if="o.isPlatform" label="Platform" color="neutral" variant="subtle" />
                    <UBadge v-if="o.isHost" label="Host" variant="subtle" />
                    <UBadge v-if="o.isPartner" label="Partner" color="info" variant="subtle" />
                  </div>
                  <div v-if="o.hostSince && (o.joinedAs !== 'host' || o.joinedVia === 'self_signup')" class="text-xs text-muted mt-1">Host since {{ fmt(o.hostSince) }}</div>
                </td>
                <td class="py-2 pr-3">
                  <div class="capitalize">{{ o.joinedAs }}</div>
                  <div class="text-xs text-muted">{{ fmt(o.joinedAt) }}, {{ viaLabel[o.joinedVia] || o.joinedVia }}</div>
                </td>
                <td class="py-2 pr-3">{{ o.members }}</td>
                <td class="py-2 pr-3">
                  <template v-if="o.pendingHostRequest">
                    <div class="text-xs text-muted mb-1">Asked {{ fmt(o.pendingHostRequest.createdAt) }}</div>
                    <div class="flex gap-1">
                      <UButton size="xs" label="Approve" :loading="busy === o.id" @click="decide(o, 'approve')" />
                      <UButton size="xs" label="Decline" color="neutral" variant="soft" :disabled="busy === o.id" @click="decide(o, 'decline')" />
                    </div>
                  </template>
                  <span v-else class="text-muted">—</span>
                </td>
                <td class="py-2 text-right">
                  <UDropdownMenu
                    v-if="!o.isPlatform"
                    :items="[[
                      { label: o.isHost ? 'Remove host' : 'Make host', onSelect: () => toggle(o, 'isHost') },
                      { label: o.isPartner ? 'Remove partner' : 'Make partner', onSelect: () => toggle(o, 'isPartner') },
                      // The host brand add-on: switch it and invoice for it (#142, D304)
                      ...(o.isHost ? [{ label: 'Brand add-on', onSelect: () => navigateTo(`/admin/${o.slug}/settings/brand`) }] : [])
                    ]]"
                  >
                    <UButton icon="i-lucide-ellipsis" size="xs" variant="ghost" :loading="busy === o.id" :aria-label="`Actions for ${o.name}`" />
                  </UDropdownMenu>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>

      <UCard>
        <template #header>
          <h3 class="font-semibold">Add a host or partner</h3>
          <p class="text-sm text-muted">Creates the organisation and, if you give an email, invites its owner. You are added as an owner too; you can leave later.</p>
        </template>
        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField label="Name">
            <UInput v-model="form.name" placeholder="Dodi World" class="w-full" />
          </UFormField>
          <UFormField label="Address" :help="form.slug ? `/admin/${form.slug}` : 'Filled in from the name'">
            <UInput v-model="form.slug" class="w-full font-mono" />
          </UFormField>
          <UFormField label="Joins as">
            <USelect v-model="form.kind" :items="[{ label: 'Partner (supplies a host)', value: 'partner' }, { label: 'Host (lists its own stays)', value: 'host' }]" class="w-full" />
          </UFormField>
          <UFormField label="Owner's email (optional)">
            <UInput v-model="form.ownerEmail" type="email" class="w-full" />
          </UFormField>
        </div>
        <template #footer>
          <UButton label="Add" :disabled="form.name.length < 2 || form.slug.length < 2" :loading="creating" @click="createOrg" />
        </template>
      </UCard>
    </div>
  </div>
</template>
