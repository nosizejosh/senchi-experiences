<script setup lang="ts">
import type { FormSubmitEvent } from '@nuxt/ui'
import { ORG_LOGO_ACCEPT, ORG_LOGO_MAX_BYTES, ORG_LOGO_WORDS, shownLogo } from '../../../../../../files/shared/utils/orgLogo'

const toast = useToast()
const route = useRoute()
const router = useRouter()
const tenantSlug = route.params.tenant_slug
const localePath = useLocalePath()

// Fetch organization data
const { data: orgData, refresh: refreshOrg } = await useFetch('/api/org/current', {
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

const orgForm = reactive<Partial<OrgSchema>>({
  name: '',
  slug: '',
  logo: undefined
})

// Initialize form with org data
watch(org, (newOrg) => {
  if (newOrg) {
    orgForm.name = newOrg.name || ''
    orgForm.slug = newOrg.slug || ''
    orgForm.logo = shownLogo(newOrg.logo)
  }
}, { immediate: true })

const saving = ref(false)

async function onSubmit(event: FormSubmitEvent<OrgSchema>) {
  saving.value = true
  try {
    await $fetch('/api/org/update', {
      method: 'PATCH',
      body: { name: event.data.name, slug: event.data.slug }
    })
    
    toast.add({
      title: 'Organization updated',
      description: 'Your organization settings have been saved.',
      icon: 'i-lucide-check',
      color: 'success'
    })
    
    // If slug changed, redirect to new URL
    if (event.data.slug !== tenantSlug) {
      await router.push(`/admin/${event.data.slug}/settings/organization`)
    } else {
      refreshOrg()
    }
  } catch (caught) {
    const error = asApiError(caught)
    toast.add({
      title: 'Error',
      description: error.data?.message || 'Failed to update organization',
      color: 'error'
    })
  } finally {
    saving.value = false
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
    await refreshOrg()
    logoSaved.value++
    toast.add({ title: 'Logo saved', icon: 'i-lucide-check', color: 'success' })
  } catch (caught) {
    const error = asApiError(caught)
    toast.add({ title: error.data?.statusMessage || 'Failed to save the logo', color: 'error' })
  } finally {
    uploading.value = false
  }
}

function onFileClick() {
  fileRef.value?.click()
}

// Danger zone
const isDeleteModalOpen = ref(false)
const deleteConfirmation = ref('')
const deleting = ref(false)

async function handleDeleteOrg() {
  if (deleteConfirmation.value !== org.value?.name) {
    toast.add({ title: 'Please type the organization name to confirm', color: 'error' })
    return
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

// Transfer ownership
const isTransferModalOpen = ref(false)
const transferEmail = ref('')
const transferring = ref(false)

async function handleTransferOwnership() {
  if (!transferEmail.value) {
    toast.add({ title: 'Email is required', color: 'error' })
    return
  }
  
  transferring.value = true
  try {
    await $fetch('/api/org/transfer', {
      method: 'POST',
      body: { email: transferEmail.value }
    })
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
    <!-- Organization Settings Form -->
    <UForm
      id="org-settings"
      :schema="orgSchema"
      :state="orgForm"
      @submit="onSubmit"
    >
      <UPageCard
        title="Organization"
        description="Manage your organization settings."
        variant="naked"
        orientation="horizontal"
        class="mb-4"
      >
        <UButton
          form="org-settings"
          label="Save changes"
          color="neutral"
          type="submit"
          :loading="saving"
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
          <UInput
            v-model="orgForm.name"
            autocomplete="off"
            class="w-full max-w-xs"
          />
        </UFormField>
        <USeparator />
        <UFormField
          name="slug"
          label="Organization URL"
          description="The unique URL identifier for your organization."
          required
          class="flex max-sm:flex-col justify-between items-start gap-4"
        >
          <UInput
            v-model="orgForm.slug"
            autocomplete="off"
            class="w-full max-w-xs"
          >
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
            <UAvatar
              :src="orgForm.logo"
              :alt="orgForm.name"
              size="lg"
            />
            <UButton
              label="Choose"
              color="neutral"
              :loading="uploading"
              @click="onFileClick"
            />
            <input
              ref="fileRef"
              type="file"
              class="hidden"
              :accept="ORG_LOGO_ACCEPT"
              @change="onFileChange"
            >
          </div>
        </UFormField>
      </UPageCard>
    </UForm>

    <!-- Danger Zone -->
    <UPageCard
      title="Danger Zone"
      description="Irreversible and destructive actions."
      variant="naked"
      class="mb-4"
    />

    <UPageCard variant="subtle" class="border-red-200 dark:border-red-800">
      <div class="flex max-sm:flex-col justify-between items-start gap-4">
        <div>
          <h4 class="font-medium text-highlighted">Transfer Ownership</h4>
          <p class="text-sm text-muted mt-1">
            Transfer this organization to another user. They will become the owner.
          </p>
        </div>
        <UButton
          label="Transfer"
          color="warning"
          variant="outline"
          @click="isTransferModalOpen = true"
        />
      </div>
      <USeparator />
      <div class="flex max-sm:flex-col justify-between items-start gap-4">
        <div>
          <h4 class="font-medium text-highlighted">Delete Organization</h4>
          <p class="text-sm text-muted mt-1">
            Permanently delete this organization and all of its data. This action cannot be undone.
          </p>
        </div>
        <UButton
          label="Delete"
          color="error"
          variant="outline"
          @click="isDeleteModalOpen = true"
        />
      </div>
    </UPageCard>

    <!-- Delete Confirmation Modal -->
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
              <UInput
                v-model="deleteConfirmation"
                :placeholder="org?.name"
                class="w-full"
              />
            </UFormField>
          </div>

          <template #footer>
            <div class="flex justify-end gap-2">
              <UButton
                color="neutral"
                variant="outline"
                @click="isDeleteModalOpen = false"
              >
                Cancel
              </UButton>
              <UButton
                color="error"
                :loading="deleting"
                :disabled="deleteConfirmation !== org?.name"
                @click="handleDeleteOrg"
              >
                Delete Organization
              </UButton>
            </div>
          </template>
        </UCard>
      </template>
    </UModal>

    <!-- Transfer Ownership Modal -->
    <UModal v-model:open="isTransferModalOpen">
      <template #content>
        <UCard>
          <template #header>
            <h3 class="text-lg font-semibold">Transfer Ownership</h3>
          </template>

          <div class="space-y-4">
            <p class="text-muted">
              Enter the email address of the user you want to transfer ownership to.
              They must be an existing member of this organization.
            </p>
            <UFormField label="New owner's email" required>
              <UInput
                v-model="transferEmail"
                type="email"
                placeholder="user@example.com"
                class="w-full"
              />
            </UFormField>
          </div>

          <template #footer>
            <div class="flex justify-end gap-2">
              <UButton
                color="neutral"
                variant="outline"
                @click="isTransferModalOpen = false"
              >
                Cancel
              </UButton>
              <UButton
                color="warning"
                :loading="transferring"
                @click="handleTransferOwnership"
              >
                Transfer Ownership
              </UButton>
            </div>
          </template>
        </UCard>
      </template>
    </UModal>
  </div>
</template>
