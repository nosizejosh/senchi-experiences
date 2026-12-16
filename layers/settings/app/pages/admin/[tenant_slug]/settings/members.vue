<script setup lang="ts">
const toast = useToast()
const { organization } = useAuth()

const canInvite = ref(false)
const canManage = ref(false)

onMounted(async () => {
  const [inviteResult, manageResult] = await Promise.all([
    organization.hasPermission({ permissions: { invitation: ['create'] } }),
    organization.hasPermission({ permissions: { member: ['update'] } })
  ])
  canInvite.value = inviteResult.data?.success === true
  canManage.value = manageResult.data?.success === true
  await loadInvitations()
})

// Fetch real organization members
const { data: membersResponse, refresh: refreshMembers } = await useFetch('/api/org/members', {
  key: 'org-members',
  default: () => ({ success: false, data: [] })
})

// Fetch pending invitations (only loaded after permission check)
const invitations = ref<any[]>([])
const invitationsLoading = ref(false)

async function loadInvitations() {
  if (!canManage.value) return
  invitationsLoading.value = true
  try {
    const res = await $fetch<{ success: boolean, data: any[] }>('/api/org/invitations')
    invitations.value = res.data
  } catch {
    invitations.value = []
  } finally {
    invitationsLoading.value = false
  }
}

async function handleCancelInvitation(id: string) {
  try {
    await $fetch(`/api/org/invitations/${id}`, { method: 'DELETE' })
    toast.add({ title: 'Invitation cancelled', color: 'success' })
    await loadInvitations()
  } catch (caught) {
    const error = asApiError(caught)
    toast.add({ title: error.data?.message || 'Failed to cancel invitation', color: 'error' })
  }
}

const members = computed(() => membersResponse.value?.data || [])

const q = ref('')

const filteredMembers = computed(() => {
  return members.value.filter((member: any) => {
    const searchTerm = q.value.toLowerCase()
    return member.name?.toLowerCase().includes(searchTerm) || 
           member.email?.toLowerCase().includes(searchTerm)
  })
})

// Invite modal state
const isInviteModalOpen = ref(false)
const inviteEmail = ref('')
const inviteRole = ref('member')
const inviteLoading = ref(false)

const roleOptions = [
  { label: 'Member', value: 'member' },
  { label: 'Admin', value: 'admin' }
]

async function handleInvite() {
  if (!inviteEmail.value) {
    toast.add({ title: 'Email is required', color: 'error' })
    return
  }
  
  inviteLoading.value = true
  try {
    const response = await $fetch('/api/org/invite', {
      method: 'POST',
      body: { email: inviteEmail.value, role: inviteRole.value }
    })
    
    toast.add({ title: (response as any).message || 'Invitation sent', color: 'success' })
    isInviteModalOpen.value = false
    inviteEmail.value = ''
    inviteRole.value = 'member'
    await loadInvitations()
  } catch (caught) {
    const error = asApiError(caught)
    toast.add({ title: error.data?.message || 'Failed to send invitation', color: 'error' })
  } finally {
    inviteLoading.value = false
  }
}

// Remove member
async function handleRemoveMember(memberId: string) {
  try {
    await $fetch(`/api/org/members/${memberId}`, { method: 'DELETE' })
    toast.add({ title: 'Member removed', color: 'success' })
    refreshMembers()
  } catch (caught) {
    const error = asApiError(caught)
    toast.add({ title: error.data?.message || 'Failed to remove member', color: 'error' })
  }
}

// Update member role
async function handleUpdateRole(memberId: string, newRole: string) {
  try {
    await $fetch(`/api/org/members/${memberId}`, {
      method: 'PATCH',
      body: { role: newRole }
    })
    toast.add({ title: 'Role updated', color: 'success' })
    refreshMembers()
  } catch (caught) {
    const error = asApiError(caught)
    toast.add({ title: error.data?.message || 'Failed to update role', color: 'error' })
  }
}

// Provide handlers to child component
provide('memberActions', {
  removeMember: handleRemoveMember,
  updateRole: handleUpdateRole
})
</script>

<template>
  <div>
    <UPageCard
      title="Members"
      description="Manage team members and their roles."
      variant="naked"
      orientation="horizontal"
      class="mb-4"
    >
      <UButton
        v-if="canManage"
        label="Invite people"
        color="neutral"
        class="w-fit lg:ms-auto"
        @click="isInviteModalOpen = true"
      />
    </UPageCard>

    <UPageCard variant="subtle" :ui="{ container: 'p-0 sm:p-0 gap-y-0', wrapper: 'items-stretch', header: 'p-4 mb-0 border-b border-default' }">
      <template #header>
        <UInput
          v-model="q"
          icon="i-lucide-search"
          placeholder="Search members"
          autofocus
          class="w-full"
        />
      </template>

      <SettingsMembersList :members="filteredMembers" :can-manage="canManage" />
    </UPageCard>

    <!-- Pending Invitations -->
    <template v-if="canManage">
      <UPageCard
        title="Pending Invitations"
        description="People who have been invited but haven't joined yet."
        variant="naked"
        orientation="horizontal"
        class="mb-4 mt-8"
      />

      <UPageCard
        variant="subtle"
        :ui="{ container: 'p-0 sm:p-0 gap-y-0' }"
      >
        <SettingsInvitationsList
          :invitations="invitations"
          :loading="invitationsLoading"
          @cancel="handleCancelInvitation"
        />
      </UPageCard>
    </template>

    <!-- Invite Modal -->
    <UModal v-model:open="isInviteModalOpen">
      <template #content>
        <UCard>
          <template #header>
            <div class="flex items-center justify-between">
              <h3 class="text-lg font-semibold">Invite Team Member</h3>
              <UButton
                icon="i-lucide-x"
                color="neutral"
                variant="ghost"
                size="sm"
                @click="isInviteModalOpen = false"
              />
            </div>
          </template>

          <div class="space-y-4">
            <UFormField label="Email address" required>
              <UInput
                v-model="inviteEmail"
                type="email"
                placeholder="colleague@company.com"
                class="w-full"
              />
            </UFormField>

            <UFormField label="Role">
              <USelect
                v-model="inviteRole"
                :items="roleOptions"
                value-key="value"
                class="w-full"
              />
            </UFormField>
          </div>

          <template #footer>
            <div class="flex justify-end gap-2">
              <UButton
                color="neutral"
                variant="outline"
                @click="isInviteModalOpen = false"
              >
                Cancel
              </UButton>
              <UButton
                :loading="inviteLoading"
                @click="handleInvite"
              >
                Send Invitation
              </UButton>
            </div>
          </template>
        </UCard>
      </template>
    </UModal>
  </div>
</template>
