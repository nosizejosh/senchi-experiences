<script setup lang="ts">
/**
 * How this organisation takes part on the platform, how it joined, and, for
 * a partner, the way to become a host (a full tenant) (D25).
 */
const { profile, refresh } = useOrgProfile()
const toast = useToast()
const asking = ref(false)
const note = ref('')

const kindLabel: Record<string, string> = { platform: 'Platform (82Brands)', host: 'Host', partner: 'Partner', organiser: 'Tour organiser' }
const viaLabel: Record<string, string> = {
  bootstrap: 'set up with the platform',
  platform: 'added by 82Brands',
  self_signup: 'signed up on its own'
}
const fmt = (d?: string | null) => d ? new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : ''

const kinds = computed(() => {
  const p = profile.value
  if (!p) return []
  return [p.isPlatform && 'Platform', p.isHost && 'Host', p.isPartner && 'Partner'].filter(Boolean) as string[]
})
const canAsk = computed(() => {
  const p = profile.value
  return !!p && p.isPartner && !p.isHost && (p.myRole === 'owner' || p.myRole === 'admin')
})

async function askToHost() {
  asking.value = true
  try {
    await $fetch<{ status: string }>('/api/org/host-request', {
      method: 'POST',
      body: { slug: profile.value!.slug, note: note.value || undefined }
    })
    toast.add({
      title: 'Request sent',
      description: '82Brands will review it and let you know.',
      color: 'success'
    })
    note.value = ''
    await refresh()
  } catch (caught) {
    const e = asApiError(caught)
    toast.add({ title: 'Could not send the request', description: e?.data?.message || e?.message, color: 'error' })
  } finally {
    asking.value = false
  }
}
</script>

<template>
  <UPageCard v-if="profile" title="On the platform" description="How this organisation takes part, and how it joined." variant="subtle">
    <div class="space-y-3 text-sm">
      <div class="flex flex-wrap items-center gap-2">
        <span class="text-muted">Kind:</span>
        <UBadge v-for="k in kinds" :key="k" :label="k" variant="subtle" />
      </div>
      <p>
        <span class="text-muted">Joined as</span> <strong>{{ profile.carOwner ? 'Car owner' : kindLabel[profile.joinedAs] || profile.joinedAs }}</strong>
        on {{ fmt(profile.joinedAt) }}, {{ viaLabel[profile.joinedVia] || profile.joinedVia }}.
      </p>
      <p v-if="profile.hostSince && (profile.joinedAs !== 'host' || profile.joinedVia === 'self_signup')">
        <span class="text-muted">Host since</span> {{ fmt(profile.hostSince) }}.
      </p>
      <p v-if="profile.partnerSince && profile.joinedAs !== 'partner'">
        <span class="text-muted">Partner since</span> {{ fmt(profile.partnerSince) }}.
      </p>
      <p v-if="profile.application && profile.application.status !== 'approved'">
        <span class="text-muted">Application:</span> {{ applicationWords(profile.application.kind, profile.application.status).label }}.
        <ULink :to="`/admin/${profile.slug}/apply`" class="font-medium text-primary underline">Open it</ULink>
      </p>
      <p v-if="profile.myRole" class="text-muted">Your role here: {{ profile.myRole }}</p>
    </div>

    <!-- Partner → host. Not for somebody who hires out cars (#1120, D530): they sell nothing a host does -->
    <div v-if="profile.isPartner && !profile.isHost && !profile.carOwner" class="mt-4 rounded-md border border-default p-4 space-y-3">
      <h4 class="font-semibold">Become a host</h4>
      <p class="text-sm text-muted">
        Hosts list their own stays and packages on the site, take bookings and get paid out by 82Brands. You keep everything you have as a partner.
      </p>
      <template v-if="profile.hostRequest?.status === 'pending'">
        <UBadge color="warning" variant="subtle" :label="`Requested on ${fmt(profile.hostRequest.createdAt)} — waiting for 82Brands`" />
      </template>
      <template v-else-if="canAsk">
        <p v-if="profile.hostRequest?.status === 'declined'" class="text-sm text-warning">
          Your last request was declined on {{ fmt(profile.hostRequest.decidedAt) }}. You can ask again.
        </p>
        <UTextarea v-model="note" :rows="2" placeholder="Optional: what you would like to list (e.g. 4 lakeside chalets)" class="w-full" />
        <UButton label="Ask to become a host" :loading="asking" @click="askToHost" />
      </template>
      <p v-else class="text-sm text-muted">Only this organisation's owner or an admin can ask.</p>
    </div>
  </UPageCard>
</template>
