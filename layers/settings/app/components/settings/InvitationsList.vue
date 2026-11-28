<script setup lang="ts">
interface OrgInvitation {
  id: string
  email: string
  role: string
  status: string
  expiresAt: string
  createdAt: string
  inviterName: string | null
  inviterEmail: string
}

const props = defineProps<{
  invitations: OrgInvitation[]
  loading?: boolean
}>()

const emit = defineEmits<{
  cancel: [id: string]
}>()

const cancellingId = ref<string | null>(null)

async function handleCancel(id: string) {
  cancellingId.value = id
  emit('cancel', id)
}

function statusColor(status: string): 'warning' | 'success' | 'error' | 'neutral' {
  if (status === 'pending') return 'warning'
  if (status === 'accepted') return 'success'
  if (status === 'declined' || status === 'cancelled') return 'error'
  return 'neutral'
}

function formatDate(date: string): string {
  return new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(new Date(date))
}

function expiresLabel(date: string): string {
  const diff = new Date(date).getTime() - Date.now()
  const days = Math.ceil(diff / (1000 * 60 * 60 * 24))
  if (days < 0) return 'Expired'
  if (days === 0) return 'Expires today'
  if (days === 1) return 'Expires tomorrow'
  return `Expires in ${days}d`
}

// Allow parent to signal when cancel finishes
watch(() => props.invitations, () => {
  cancellingId.value = null
})
</script>

<template>
  <ul class="divide-y divide-default">
    <li
      v-if="loading"
      class="py-8 text-center text-muted"
    >
      <UIcon name="i-lucide-loader-2" class="animate-spin mx-auto" />
    </li>

    <li
      v-for="invite in invitations"
      v-else
      :key="invite.id"
      class="flex items-center gap-3 px-4 py-3"
      :class="invite.status !== 'pending' ? 'opacity-60' : ''"
    >
      <div class="flex-1 min-w-0">
        <p class="text-sm font-medium truncate">{{ invite.email }}</p>
        <p class="text-xs text-muted mt-0.5">
          Invited by {{ invite.inviterName || invite.inviterEmail }} · {{ formatDate(invite.createdAt) }}
        </p>
      </div>

      <div class="flex items-center gap-1.5 shrink-0">
        <UBadge
          :label="invite.role"
          color="neutral"
          variant="outline"
          size="sm"
          class="capitalize hidden sm:flex"
        />
        <UBadge
          :label="invite.status"
          :color="statusColor(invite.status)"
          variant="soft"
          size="sm"
          class="capitalize"
        />
      </div>

      <span
        v-if="invite.status === 'pending'"
        class="text-xs text-muted shrink-0 hidden md:block w-24 text-right"
      >
        {{ expiresLabel(invite.expiresAt) }}
      </span>

      <UButton
        v-if="invite.status === 'pending'"
        label="Revoke"
        color="error"
        variant="ghost"
        size="xs"
        :loading="cancellingId === invite.id"
        @click="handleCancel(invite.id)"
      />
      <div v-else class="w-14 shrink-0" />
    </li>

    <li
      v-if="!loading && !invitations.length"
      class="py-8 text-center text-sm text-muted"
    >
      No pending invitations
    </li>
  </ul>
</template>
