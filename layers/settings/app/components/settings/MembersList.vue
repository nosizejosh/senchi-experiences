<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'

interface OrgMember {
  id: string
  userId: string
  name: string
  email: string
  role: string
  avatar: { src?: string; alt?: string }
}

defineProps<{
  members: OrgMember[]
  canManage: boolean
}>()

// Inject member actions from parent
const memberActions = inject<{
  removeMember: (id: string) => Promise<void>
  updateRole: (id: string, role: string) => Promise<void>
}>('memberActions')

const roleOptions = [
  { label: 'Member', value: 'member' },
  { label: 'Admin', value: 'admin' },
  { label: 'Owner', value: 'owner' }
]

function getMenuItems(member: OrgMember): DropdownMenuItem[] {
  return [{
    label: 'Remove member',
    icon: 'i-lucide-user-minus',
    color: 'error' as const,
    onSelect: () => memberActions?.removeMember(member.id)
  }]
}

function handleRoleChange(memberId: string, newRole: string) {
  memberActions?.updateRole(memberId, newRole)
}
</script>

<template>
  <ul role="list" class="divide-y divide-default">
    <li
      v-for="member in members"
      :key="member.id"
      class="flex items-center justify-between gap-3 py-3 px-4 sm:px-6"
    >
      <div class="flex items-center gap-3 min-w-0">
        <UAvatar
          v-bind="member.avatar"
          size="md"
        />

        <div class="text-sm min-w-0">
          <p class="text-highlighted font-medium truncate">
            {{ member.name }}
          </p>
          <p class="text-muted truncate">
            {{ member.email }}
          </p>
        </div>
      </div>

      <div class="flex items-center gap-3">
        <template v-if="canManage">
          <USelect
            :model-value="member.role"
            :items="roleOptions"
            :aria-label="`Role of ${member.name || member.email}`"
            value-key="value"
            color="neutral"
            :ui="{ value: 'capitalize', item: 'capitalize' }"
            @update:model-value="(val) => handleRoleChange(member.id, val)"
          />
          <UDropdownMenu :items="getMenuItems(member)" :content="{ align: 'end' }">
            <UButton
              icon="i-lucide-ellipsis-vertical"
              color="neutral"
              variant="ghost"
              :aria-label="`Actions for ${member.name || member.email}`"
            />
          </UDropdownMenu>
        </template>
        <UBadge v-else :label="member.role" color="neutral" variant="soft" class="capitalize" />
      </div>
    </li>

    <!-- Empty state -->
    <li v-if="!members.length" class="py-8 text-center text-muted">
      No members found
    </li>
  </ul>
</template>
