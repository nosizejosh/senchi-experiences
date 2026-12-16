<script setup lang="ts">
/**
 * Files (#267, D164): the organisation's own store for partner documents
 * (agreements, licences, insurance) and photos. Owners, admins and
 * sys-admins; the server refuses everyone else the page and the API.
 * docs/manual/24-files.md
 */
interface OrgFile { id: string, name: string, type: string, size: number, createdAt: string, uploadedBy: string | null }

definePageMeta({ layout: 'admin' })

const route = useRoute()
const toast = useToast()
const slug = computed(() => route.params.tenant_slug as string)
const { data, error, status, refresh } = await useFetch<{ files: OrgFile[] }>('/api/org/files', { query: { slug }, watch: [slug] })
const files = computed(() => data.value?.files ?? [])

const picker = ref<HTMLInputElement | null>(null)
const uploading = ref(false)
async function upload(e: Event) {
  const input = e.target as HTMLInputElement
  const chosen = input.files?.[0]
  input.value = ''
  if (!chosen) return
  if (chosen.size > ORG_FILE_MAX_BYTES) {
    toast.add({ title: 'That file is over 10 MB', color: 'error' })
    return
  }
  const body = new FormData()
  body.append('file', chosen)
  uploading.value = true
  try {
    await $fetch('/api/org/files', { method: 'POST', query: { slug: slug.value }, body })
    toast.add({ title: `${chosen.name} added`, color: 'success' })
    await refresh()
  } catch (caught) {
    toast.add({ title: 'Could not add the file', description: asApiError(caught).statusMessage, color: 'error' })
  } finally {
    uploading.value = false
  }
}

const removing = ref<OrgFile | null>(null)
const removeOpen = computed({ get: () => !!removing.value, set: (v) => { if (!v) removing.value = null } })
async function remove() {
  const f = removing.value
  if (!f) return
  try {
    await $fetch(`/api/org/files/${f.id}`, { method: 'DELETE', query: { slug: slug.value } })
    toast.add({ title: `${f.name} removed from the list`, color: 'success' })
    removing.value = null
    await refresh()
  } catch (caught) {
    toast.add({ title: 'Could not remove it', description: asApiError(caught).statusMessage, color: 'error' })
  }
}

const openUrl = (f: OrgFile) => `/api/org/files/${f.id}?slug=${encodeURIComponent(slug.value)}`
const kb = (n: number) => n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Accra' })
const icon = (t: string) => t === 'application/pdf' ? 'i-lucide-file-text' : 'i-lucide-image'
</script>

<template>
  <UDashboardPanel id="files">
    <template #header>
      <UDashboardNavbar title="Files">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <HelpButton />
          <UButton label="Add a file" icon="i-lucide-upload" :loading="uploading" @click="picker?.click()" />
          <input ref="picker" type="file" class="sr-only" accept="application/pdf,image/jpeg,image/png,image/webp" aria-label="Choose a file to add" @change="upload">
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <p class="mb-4 text-sm text-muted">
        Your organisation's documents and photos: signed agreements, licences, insurance, safety checks. PDFs and photos up to 10 MB. Only your owners and admins can see them; guests never do.
      </p>
      <UAlert v-if="error" color="error" variant="subtle" title="Could not load the files" :description="error.statusMessage || error.message" class="mb-4" />
      <USkeleton v-else-if="status === 'pending'" class="h-32 w-full" />
      <div v-else-if="!files.length" class="rounded-lg border border-dashed border-default p-8 text-center text-sm text-muted">
        No files yet. <strong>Add a file</strong> to keep a partner's licence or a signed agreement here.
      </div>
      <ul v-else class="divide-y divide-default rounded-lg border border-default">
        <li v-for="f in files" :key="f.id" class="flex items-center gap-3 px-4 py-3">
          <UIcon :name="icon(f.type)" class="size-5 shrink-0 text-muted" />
          <div class="min-w-0 flex-1">
            <a :href="openUrl(f)" target="_blank" rel="noopener" class="block truncate font-medium hover:underline">{{ f.name }}</a>
            <p class="text-xs text-muted">
              {{ kb(f.size) }} · added {{ day(f.createdAt) }}<template v-if="f.uploadedBy"> by {{ f.uploadedBy }}</template>
            </p>
          </div>
          <UButton :to="openUrl(f)" target="_blank" external icon="i-lucide-external-link" color="neutral" variant="ghost" :aria-label="`Open ${f.name}`" />
          <UButton icon="i-lucide-archive" color="neutral" variant="ghost" :aria-label="`Remove ${f.name}`" @click="removing = f" />
        </li>
      </ul>
    </template>
  </UDashboardPanel>

  <UModal v-model:open="removeOpen" title="Remove this file from the list?" description="It is archived, not destroyed: the stored copy is kept.">
    <template #body>
      <p class="text-sm">
        <strong>{{ removing?.name }}</strong> will no longer be listed or open from here.
      </p>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton label="Keep it" color="neutral" variant="ghost" @click="removing = null" />
        <UButton label="Remove" color="error" @click="remove" />
      </div>
    </template>
  </UModal>
</template>
