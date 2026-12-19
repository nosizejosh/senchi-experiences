<script setup lang="ts">
interface ResourcePermission {
  name: string
  label: string
  actions: string[]
  permissions: Record<string, string[]>
}

interface RoleMeta {
  label: string
  description: string
  color: string
}

interface RolesData {
  resources: ResourcePermission[]
  roles: string[]
  metadata: Record<string, RoleMeta>
}

const route = useRoute()
const tenantSlug = route.params.tenant_slug

const { data: rolesResponse } = await useFetch<{ success: boolean, data: RolesData }>('/api/org/roles', {
  key: 'org-roles'
})

const { data: membersResponse } = await useFetch<{ success: boolean, data: any[] }>('/api/org/members', {
  key: 'org-members'
})

const rolesData = computed(() => rolesResponse.value?.data)
const members = computed(() => membersResponse.value?.data || [])

const memberCountByRole = computed(() => {
  const counts: Record<string, number> = {}
  for (const m of members.value) {
    counts[m.role] = (counts[m.role] || 0) + 1
  }
  return counts
})

const roleColorMap: Record<string, 'primary' | 'info' | 'success' | 'neutral' | 'warning'> = {
  owner: 'primary',
  admin: 'info',
  member: 'success',
  viewer: 'neutral'
}

function hasPermission(resource: ResourcePermission, role: string, action: string): boolean {
  return (resource.permissions[role] || []).includes(action)
}

function allActions(resource: ResourcePermission, role: string): boolean {
  return resource.actions.every(a => hasPermission(resource, role, a))
}

function noActions(resource: ResourcePermission, role: string): boolean {
  return resource.actions.every(a => !hasPermission(resource, role, a))
}
</script>

<template>
  <div class="space-y-8">
    <!-- Header -->
    <UPageCard
      title="Roles & Permissions"
      description="View the access levels for each role in your organization. Roles are assigned when inviting or updating members."
      variant="naked"
    />

    <!-- Role Cards -->
    <div v-if="rolesData" class="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <UCard
        v-for="role in rolesData.roles"
        :key="role"
        :ui="{ body: 'p-4 flex flex-col gap-3 h-full' }"
      >
        <UBadge
          :label="rolesData.metadata[role]?.label ?? role"
          :color="roleColorMap[role] ?? 'neutral'"
          variant="soft"
          class="capitalize self-start"
        />

        <p class="text-xs text-muted leading-relaxed flex-1">
          {{ rolesData.metadata[role]?.description ?? '' }}
        </p>

        <div class="flex items-center gap-1.5 pt-2 border-t border-default">
          <UIcon name="i-lucide-users" class="size-3 text-muted shrink-0" />
          <span class="text-xs text-muted tabular-nums">
            {{ memberCountByRole[role] ?? 0 }}
            {{ (memberCountByRole[role] ?? 0) === 1 ? 'member' : 'members' }}
          </span>
        </div>
      </UCard>
    </div>

    <!-- Permission Matrix -->
    <UPageCard variant="subtle" :ui="{ container: 'p-0 sm:p-0' }">
      <template #header>
        <div class="px-4 py-3 border-b border-default">
          <h3 class="text-sm font-semibold">Permission Matrix</h3>
          <p class="text-xs text-muted mt-0.5">What each role can do across all resources</p>
        </div>
      </template>

      <div class="overflow-x-auto" tabindex="0" role="region" aria-label="Table, scrolls sideways">
        <table class="w-full text-sm">
          <thead>
            <tr class="border-b border-default">
              <th class="text-left px-4 py-2.5 font-medium text-muted w-40">Resource</th>
              <th
                v-for="role in rolesData?.roles"
                :key="role"
                class="text-center px-3 py-2.5 font-medium min-w-28"
              >
                <UBadge
                  :label="rolesData?.metadata[role]?.label ?? role"
                  :color="roleColorMap[role] ?? 'neutral'"
                  variant="soft"
                  class="capitalize"
                />
              </th>
            </tr>
          </thead>

          <tbody>
            <template v-if="rolesData">
              <tr
                v-for="resource in rolesData.resources"
                :key="resource.name"
                class="border-b border-default last:border-0 hover:bg-elevated/50 transition-colors"
              >
                <td class="px-4 py-3">
                  <p class="font-medium text-highlighted">{{ resource.label }}</p>
                  <p class="text-xs text-muted mt-0.5">
                    {{ resource.actions.join(' · ') }}
                  </p>
                </td>

                <td
                  v-for="role in rolesData.roles"
                  :key="role"
                  class="px-3 py-3 text-center align-middle"
                >
                  <!-- Full access -->
                  <UIcon
                    v-if="allActions(resource, role)"
                    name="i-lucide-check-circle-2"
                    class="text-success mx-auto"
                  />
                  <!-- No access -->
                  <UIcon
                    v-else-if="noActions(resource, role)"
                    name="i-lucide-minus"
                    class="text-muted mx-auto"
                  />
                  <!-- Partial access -->
                  <div v-else class="flex flex-wrap gap-0.5 justify-center">
                    <UTooltip
                      v-for="action in resource.actions"
                      :key="action"
                      :text="action"
                    >
                      <span
                        class="inline-block w-2 h-2 rounded-full"
                        :class="hasPermission(resource, role, action) ? 'bg-success' : 'bg-default'"
                      />
                    </UTooltip>
                  </div>
                </td>
              </tr>
            </template>

            <tr v-else>
              <td colspan="5" class="px-4 py-8 text-center text-muted">
                <UIcon name="i-lucide-loader-2" class="animate-spin mx-auto" />
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <template #footer>
        <div class="px-4 py-3 flex items-center gap-4 text-xs text-muted border-t border-default">
          <span class="flex items-center gap-1.5">
            <UIcon name="i-lucide-check-circle-2" class="text-success" /> Full access
          </span>
          <span class="flex items-center gap-1.5">
            <span class="inline-flex gap-0.5">
              <span class="inline-block w-2 h-2 rounded-full bg-success" />
              <span class="inline-block w-2 h-2 rounded-full bg-default" />
            </span>
            Partial access
          </span>
          <span class="flex items-center gap-1.5">
            <UIcon name="i-lucide-minus" class="text-muted" /> No access
          </span>
        </div>
      </template>
    </UPageCard>

    <!-- Manage Members Link -->
    <p class="text-sm text-muted text-center pb-4">
      To change a member's role, go to
      <ULink :to="`/admin/${tenantSlug}/settings/members`" class="text-primary font-medium">
        Members
      </ULink>.
    </p>
  </div>
</template>
