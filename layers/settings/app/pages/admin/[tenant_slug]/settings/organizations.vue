<script setup lang="ts">
import type { FormSubmitEvent } from '@nuxt/ui'
import { ORG_LOGO_ACCEPT, ORG_LOGO_MAX_BYTES, ORG_LOGO_WORDS, shownLogo } from '../../../../../../files/shared/utils/orgLogo'

// ── Shared ─────────────────────────────────────────────────────────────────────
const route = useRoute()
const router = useRouter()
const auth = useAuth()
const toast = useToast()
const localePath = useLocalePath()

const tenantSlug = route.params.tenant_slug as string

// ── Current org settings (server API — supports logo) ─────────────────────────

const { data: orgData, refresh: refreshCurrentOrg } = await useFetch('/api/org/current', {
  key: 'current-org',
  default: () => ({ success: false, data: null })
})

const org = computed(() => orgData.value?.data)

const fileRef = ref<HTMLInputElement>()

const orgSchema = z.object({
  name: z.string().min(2, 'Organization name is too short'),
  slug: z.string().min(2, 'Slug is too short').regex(/^[a-z0-9-]+$/, 'Slug can only contain lowercase letters, numbers, and hyphens'),
  logo: z.string().optional()
})

type OrgSchema = z.output<typeof orgSchema>

const orgForm = reactive<Partial<OrgSchema>>({ name: '', slug: '', logo: undefined })

watch(org, (newOrg) => {
  if (newOrg) {
    orgForm.name = newOrg.name || ''
    orgForm.slug = newOrg.slug || ''
    orgForm.logo = shownLogo(newOrg.logo)
  }
}, { immediate: true })

const savingSettings = ref(false)

async function onSubmitSettings(event: FormSubmitEvent<OrgSchema>): Promise<void> {
  savingSettings.value = true
  try {
    await $fetch('/api/org/update', { method: 'PATCH', body: { name: event.data.name, slug: event.data.slug } })
    toast.add({ title: 'Organization updated', description: 'Your settings have been saved.', icon: 'i-lucide-check', color: 'success' })
    if (event.data.slug !== tenantSlug) {
      await router.push(`/admin/${event.data.slug}/settings/organizations`)
    } else {
      await refreshCurrentOrg()
    }
  } catch (caught) {
    const error = asApiError(caught)
    toast.add({ title: 'Error', description: error.data?.message || 'Failed to update organization', color: 'error' })
  } finally {
    savingSettings.value = false
  }
}

const uploading = ref(false)
// The side menu keeps its own list: tell it
const logoSaved = useState<number>('org-logo-saved', () => 0)

// The file is uploaded and saved at once, at an address that works everywhere (#751)
async function onFileChange(e: Event): Promise<void> {
  const input = e.target as HTMLInputElement
  const chosen = input.files?.[0]
  // Cleared, so choosing the same file again after a refusal tries again
  input.value = ''
  if (!chosen) return
  if (chosen.size > ORG_LOGO_MAX_BYTES) {
    toast.add({ title: ORG_LOGO_WORDS.size, color: 'error' })
    return
  }
  const form = new FormData()
  form.append('file', chosen)
  uploading.value = true
  try {
    const { logo } = await $fetch<{ logo: string }>('/api/org/logo', { method: 'POST', body: form })
    orgForm.logo = logo
    await refreshCurrentOrg()
    await fetchOrgs()
    logoSaved.value++
    toast.add({ title: 'Logo saved', icon: 'i-lucide-check', color: 'success' })
  } catch (caught) {
    const error = asApiError(caught)
    toast.add({ title: error.data?.statusMessage || 'Failed to save the logo', color: 'error' })
  } finally {
    uploading.value = false
  }
}

function onFileClick(): void { fileRef.value?.click() }

// ── All orgs list (Better Auth client) ───────────────────────────────────────

interface OrgItem {
  id: string
  name: string
  slug: string
  logo?: string | null
}

const organizations = ref<OrgItem[]>([])
const loadingOrgs = ref(false)
const activeOrgId = computed(() =>
  (auth.session.value as any)?.activeOrganizationId as string | null ?? null
)

async function fetchOrgs(): Promise<void> {
  loadingOrgs.value = true
  try {
    const res = await auth.organization.list({}) as { data?: OrgItem[] } | OrgItem[]
    organizations.value = Array.isArray(res) ? res : (res?.data ?? [])
  } catch {
    organizations.value = []
  } finally {
    loadingOrgs.value = false
  }
}

async function setActiveOrg(orgId: string, orgSlug: string): Promise<void> {
  try {
    await auth.organization.setActive({ organizationId: orgId })
    await auth.fetchSession()
    await fetchOrgs()
    await refreshCurrentOrg()
    await navigateTo(`/admin/${orgSlug}/settings/organizations`)
  } catch (e) {
    toast.add({ title: (e as Error)?.message ?? 'Failed to switch organization', color: 'error' })
  }
}

onMounted(() => { fetchOrgs() })

// ── Create org ─────────────────────────────────────────────────────────────────

const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

function generateSlug(name: string): string {
  return name.toLowerCase().trim()
    .replace(/[^a-z0-9\s-]/g, '').split(/\s+/).filter(Boolean).join('-')
    .replace(/-+/g, '-').replace(/^-|-$/g, '')
}

// Organisations are created by 82Brands unless self sign-up is on (D24)
const { data: signupStatus } = await useFetch<{ tenantSignup: boolean }>('/api/platform/signup')
const canCreateOrg = computed(() => (auth.user.value as any)?.role === 'sys-admin')
// Anyone else applies with another business, while self sign-up is on (#68, D291)
const canApply = computed(() => !canCreateOrg.value && signupStatus.value?.tenantSignup === true)

const createName = ref('')
const createSlug = ref('')
const creating = ref(false)
const createError = ref('')

watch(createName, (v) => { if (v && !createSlug.value) createSlug.value = generateSlug(v) })

async function createOrg(): Promise<void> {
  createError.value = ''
  if (!createName.value.trim()) { createError.value = 'Organization name is required'; return }
  const slug = createSlug.value.trim() || generateSlug(createName.value)
  if (!slugRegex.test(slug) || slug.length < 2) { createError.value = 'Slug must be 2+ characters: lowercase, numbers, hyphens only'; return }

  creating.value = true
  try {
    const res = (await auth.organization.create({ name: createName.value.trim(), slug })) as unknown as { data?: { id?: string; name?: string; slug?: string }; error?: { message?: string } }
    if (res.error) throw new Error(res.error.message ?? 'Failed to create organization')
    toast.add({ title: `Organization "${res.data?.name ?? createName.value}" created.`, color: 'success' })
    createName.value = ''
    createSlug.value = ''
    await fetchOrgs()
    const newSlug = res.data?.slug
    const newId = res.data?.id
    if (newSlug && newId) {
      await auth.organization.setActive({ organizationId: newId })
      await auth.fetchSession()
      await navigateTo(`/admin/${newSlug}/settings/organizations`)
    }
  } catch (caught) {
    const e = asApiError(caught)
    createError.value = e?.message ?? 'Failed to create organization'
  } finally {
    creating.value = false
  }
}

// ── Edit org slideover (non-active orgs) ─────────────────────────────────────

const editingOrg = ref<OrgItem | null>(null)
const editName = ref('')
const editSlug = ref('')
const editSlugManual = ref(false)
const savingEdit = ref(false)
const editOpen = computed({
  get: () => !!editingOrg.value,
  set: (v) => { if (!v) editingOrg.value = null }
})

function openEdit(item: OrgItem): void {
  editingOrg.value = item
  editName.value = item.name
  editSlug.value = item.slug
  editSlugManual.value = false
}

watch(editName, (v) => { if (v && !editSlugManual.value) editSlug.value = generateSlug(v) })

async function saveEdit(): Promise<void> {
  if (!editingOrg.value) return
  if (!editName.value.trim()) { toast.add({ title: 'Organization name is required', color: 'error' }); return }
  const slug = editSlug.value.trim() || generateSlug(editName.value)
  if (!slugRegex.test(slug) || slug.length < 2) { toast.add({ title: 'Slug must be 2+ characters: lowercase, numbers, hyphens only', color: 'error' }); return }

  savingEdit.value = true
  try {
    const wasActive = editingOrg.value.id === activeOrgId.value
    const res = (await auth.organization.update({
      organizationId: editingOrg.value.id,
      data: { name: editName.value.trim(), slug }
    })) as unknown as { data?: OrgItem; error?: { message?: string } }
    if (res.error) throw new Error(res.error.message ?? 'Failed to update organization')
    toast.add({ title: `Organization "${editName.value}" updated.`, color: 'success' })
    editingOrg.value = null
    await fetchOrgs()
    if (wasActive) await navigateTo(`/admin/${slug}/settings/organizations`)
  } catch (caught) {
    const e = asApiError(caught)
    toast.add({ title: e?.message ?? 'Failed to update organization', color: 'error' })
  } finally {
    savingEdit.value = false
  }
}

// ── Danger zone ───────────────────────────────────────────────────────────────

const isDeleteModalOpen = ref(false)
const deleteConfirmation = ref('')
const deleting = ref(false)

async function handleDeleteOrg(): Promise<void> {
  if (deleteConfirmation.value !== org.value?.name) {
    toast.add({ title: 'Please type the organization name to confirm', color: 'error' }); return
  }
  deleting.value = true
  try {
    await $fetch('/api/org/delete', { method: 'DELETE' })
    toast.add({ title: 'Organization deleted', color: 'success' })
    await router.push(localePath('/'))
  } catch (caught) {
    const error = asApiError(caught)
    toast.add({ title: error.data?.message || 'Failed to delete organization', color: 'error' })
  } finally {
    deleting.value = false
  }
}

const isTransferModalOpen = ref(false)
const transferEmail = ref('')
const transferring = ref(false)

async function handleTransferOwnership(): Promise<void> {
  if (!transferEmail.value) { toast.add({ title: 'Email is required', color: 'error' }); return }
  transferring.value = true
  try {
    await $fetch('/api/org/transfer', { method: 'POST', body: { email: transferEmail.value } })
    toast.add({ title: 'Ownership transfer initiated', color: 'success' })
    isTransferModalOpen.value = false
    transferEmail.value = ''
  } catch (caught) {
    const error = asApiError(caught)
    toast.add({ title: error.data?.message || 'Failed to transfer ownership', color: 'error' })
  } finally {
    transferring.value = false
  }
}
</script>

<template>
  <div class="space-y-8">
    <!-- ── Kind and join history; partner → host (D25) ─────────────────────── -->
    <SettingsOrgPlatformCard />

    <!-- ── Current org settings ──────────────────────────────────────────────── -->
    <UForm id="org-settings" :schema="orgSchema" :state="orgForm" @submit="onSubmitSettings">
      <UPageCard
        title="Organization"
        description="Manage your current organization settings."
        variant="naked"
        orientation="horizontal"
        class="mb-4"
      >
        <UButton
          form="org-settings"
          label="Save changes"
          color="neutral"
          type="submit"
          :loading="savingSettings"
          class="w-fit lg:ms-auto"
        />
      </UPageCard>

      <UPageCard variant="subtle">
        <UFormField
          name="name"
          label="Organization Name"
          description="The name of your organization as it appears across the platform."
          required
          class="flex max-sm:flex-col justify-between items-start gap-4"
        >
          <UInput v-model="orgForm.name" autocomplete="off" class="w-full max-w-xs" />
        </UFormField>
        <USeparator />
        <UFormField
          name="slug"
          label="Organization URL"
          description="The unique URL identifier for your organization."
          required
          class="flex max-sm:flex-col justify-between items-start gap-4"
        >
          <UInput v-model="orgForm.slug" autocomplete="off" class="w-full max-w-xs">
            <template #leading>
              <span class="text-muted text-sm">/</span>
            </template>
          </UInput>
        </UFormField>
        <USeparator />
        <UFormField
          name="logo"
          label="Logo"
          description="JPG, PNG, GIF or WebP, up to 1 MB. Saved as soon as you choose it."
          class="flex max-sm:flex-col justify-between sm:items-center gap-4"
        >
          <div class="flex flex-wrap items-center gap-3">
            <UAvatar :src="orgForm.logo" :alt="orgForm.name" size="lg" />
            <UButton label="Choose" color="neutral" :loading="uploading" @click="onFileClick" />
            <input ref="fileRef" type="file" class="hidden" :accept="ORG_LOGO_ACCEPT" @change="onFileChange">
          </div>
        </UFormField>
      </UPageCard>
    </UForm>

    <!-- ── All organizations ──────────────────────────────────────────────────── -->
    <UPageCard
      title="All Organizations"
      description="Switch between your organizations or create a new one."
      variant="naked"
      class="mb-4"
    />

    <UPageCard v-if="loadingOrgs" variant="subtle">
      <div class="flex items-center justify-center py-8">
        <UIcon name="i-lucide-loader-2" class="animate-spin text-xl text-muted" />
      </div>
    </UPageCard>

    <UPageCard v-else-if="organizations.length > 0" variant="subtle">
      <div class="space-y-3">
        <div
          v-for="item in organizations"
          :key="item.id"
          class="flex items-center justify-between gap-4 p-4 border border-default rounded-md"
        >
          <div class="flex items-center gap-3 min-w-0">
            <UAvatar v-if="shownLogo(item.logo)" :src="shownLogo(item.logo)" :alt="item.name" size="sm" />
            <span
              v-else
              class="flex size-9 shrink-0 items-center justify-center rounded-full bg-elevated text-sm font-semibold text-muted"
            >
              {{ item.name?.[0]?.toUpperCase() ?? '?' }}
            </span>
            <div class="min-w-0">
              <p class="font-medium text-highlighted truncate">{{ item.name }}</p>
              <p class="text-xs text-muted">{{ item.slug }}</p>
            </div>
          </div>
          <div class="flex shrink-0 items-center gap-2">
            <template v-if="activeOrgId === item.id">
              <UBadge color="success" variant="subtle" size="xs">Active</UBadge>
            </template>
            <template v-else>
              <UButton label="Edit" icon="i-lucide-pencil" color="neutral" variant="ghost" size="sm" @click="openEdit(item)" />
              <UButton label="Switch" color="neutral" variant="outline" size="sm" @click="setActiveOrg(item.id, item.slug)" />
            </template>
          </div>
        </div>
      </div>
    </UPageCard>

    <UPageCard v-if="canApply" variant="subtle">
      <p class="text-sm font-medium text-highlighted">Sell with a business of your own</p>
      <p class="text-sm text-muted">Name it, then tell 82Brands about it. We read every application before a business can sell.</p>
      <UButton to="/signup/business" label="Apply with another business" color="neutral" variant="outline" class="mt-3 w-fit" />
    </UPageCard>

    <!-- ── Create new org: 82Brands only (D24, D291) ────── -->
    <UPageCard v-if="canCreateOrg" variant="subtle">
      <p class="text-sm font-medium text-highlighted mb-4">Create a new organization</p>
      <div class="space-y-4 max-w-sm">
        <UFormField label="Organization name" required>
          <UInput v-model="createName" placeholder="Acme Inc" :disabled="creating" class="w-full" />
        </UFormField>
        <UFormField label="Slug" required>
          <template #description>
            <span class="text-xs text-muted">Unique URL identifier (e.g. acme-inc)</span>
          </template>
          <UInput v-model="createSlug" placeholder="acme-inc" :disabled="creating" class="w-full" />
        </UFormField>
        <UAlert v-if="createError" color="error" variant="subtle" :title="createError" @close="createError = ''" />
        <UButton label="Create organization" icon="i-lucide-plus" :loading="creating" :disabled="creating" @click="createOrg" />
      </div>
    </UPageCard>

    <!-- ── Danger zone ────────────────────────────────────────────────────────── -->
    <UPageCard title="Danger Zone" description="Irreversible and destructive actions." variant="naked" class="mb-4" />

    <UPageCard variant="subtle" class="border-red-200 dark:border-red-800">
      <div class="flex max-sm:flex-col justify-between items-start gap-4">
        <div>
          <h4 class="font-medium text-highlighted">Transfer Ownership</h4>
          <p class="text-sm text-muted mt-1">Transfer this organization to another user. They will become the owner.</p>
        </div>
        <UButton label="Transfer" color="warning" variant="outline" @click="isTransferModalOpen = true" />
      </div>
      <USeparator />
      <div class="flex max-sm:flex-col justify-between items-start gap-4">
        <div>
          <h4 class="font-medium text-highlighted">Delete Organization</h4>
          <p class="text-sm text-muted mt-1">Permanently delete this organization and all of its data. This action cannot be undone.</p>
        </div>
        <UButton label="Delete" color="error" variant="outline" @click="isDeleteModalOpen = true" />
      </div>
    </UPageCard>

    <!-- ── Edit slideover ─────────────────────────────────────────────────────── -->
    <USlideover v-model:open="editOpen" side="right" :ui="{ content: 'max-w-md' }">
      <template #header>
        <p class="font-semibold text-highlighted">Edit organization</p>
      </template>
      <template #body>
        <div v-if="editingOrg" class="space-y-4 p-4">
          <UFormField label="Organization name" required>
            <UInput v-model="editName" placeholder="Acme Inc" :disabled="savingEdit" class="w-full" />
          </UFormField>
          <UFormField label="Slug" required>
            <template #description>
              <span class="text-xs text-muted">Unique URL identifier (e.g. acme-inc)</span>
            </template>
            <UInput v-model="editSlug" placeholder="acme-inc" :disabled="savingEdit" class="w-full" @input="editSlugManual = true" />
          </UFormField>
        </div>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2 p-4">
          <UButton label="Cancel" color="neutral" variant="outline" @click="editingOrg = null" />
          <UButton label="Save changes" color="primary" :loading="savingEdit" @click="saveEdit" />
        </div>
      </template>
    </USlideover>

    <!-- ── Delete modal ───────────────────────────────────────────────────────── -->
    <UModal v-model:open="isDeleteModalOpen">
      <template #content>
        <UCard>
          <template #header>
            <div class="flex items-center gap-3">
              <div class="p-2 rounded-full bg-red-100 dark:bg-red-900/30">
                <UIcon name="i-lucide-alert-triangle" class="h-5 w-5 text-red-600" />
              </div>
              <h3 class="text-lg font-semibold">Delete Organization</h3>
            </div>
          </template>
          <div class="space-y-4">
            <p class="text-muted">
              This action <strong>cannot be undone</strong>. This will permanently delete the
              <strong>{{ org?.name }}</strong> organization, all projects, members, and data.
            </p>
            <UFormField :label="`Type '${org?.name}' to confirm`">
              <UInput v-model="deleteConfirmation" :placeholder="org?.name" class="w-full" />
            </UFormField>
          </div>
          <template #footer>
            <div class="flex justify-end gap-2">
              <UButton color="neutral" variant="outline" @click="isDeleteModalOpen = false">Cancel</UButton>
              <UButton color="error" :loading="deleting" :disabled="deleteConfirmation !== org?.name" @click="handleDeleteOrg">Delete Organization</UButton>
            </div>
          </template>
        </UCard>
      </template>
    </UModal>

    <!-- ── Transfer modal ─────────────────────────────────────────────────────── -->
    <UModal v-model:open="isTransferModalOpen">
      <template #content>
        <UCard>
          <template #header>
            <h3 class="text-lg font-semibold">Transfer Ownership</h3>
          </template>
          <div class="space-y-4">
            <p class="text-muted">Enter the email of the user you want to transfer ownership to. They must be an existing member of this organization.</p>
            <UFormField label="New owner's email" required>
              <UInput v-model="transferEmail" type="email" placeholder="user@example.com" class="w-full" />
            </UFormField>
          </div>
          <template #footer>
            <div class="flex justify-end gap-2">
              <UButton color="neutral" variant="outline" @click="isTransferModalOpen = false">Cancel</UButton>
              <UButton color="warning" :loading="transferring" @click="handleTransferOwnership">Transfer Ownership</UButton>
            </div>
          </template>
        </UCard>
      </template>
    </UModal>
  </div>
</template>
