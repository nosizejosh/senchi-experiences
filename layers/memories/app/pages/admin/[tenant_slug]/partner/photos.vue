<script setup lang="ts">
/**
 * Photos for the group (#587, D208's second slice): the photographer's set.
 * A partner whose stop delivers photos to a group's album adds its photos
 * and clips here, from the trip's first day until the album ends, and takes
 * back its own. They go on their own shelf in the album, credited to the
 * partner. The partner never sees the group's own photos, names or link.
 * Owners and admins add and take back; members look. docs/manual/23-partners.md
 */
import type { AlbumLimits } from '../../../../../shared/utils/memoryLimits'
import { ghanaDate } from '../../../../../../booking/shared/utils/receipt'

interface PhotoSet { lineId: string, code: string, label: string, onDate: string, state: 'before' | 'open' | 'ended', booked: boolean, opensOn: string, keptUntil: string, count: number }
interface Item { id: string, kind: 'photo' | 'clip', takenAt: string, seconds: number | null, hasSmall: boolean }

const route = useRoute()
const router = useRouter()
const toast = useToast()
const slug = computed(() => route.params.tenant_slug as string)
const line = computed(() => typeof route.query.line === 'string' ? route.query.line : '')
const { data: list, error } = await useFetch<{ sets: PhotoSet[], canChange: boolean }>(() => `/api/partner/${slug.value}/photo-sets`)
const { data: one, refresh } = await useFetch<{ set: PhotoSet, canChange: boolean, limits: AlbumLimits, items: Item[] }>(() => `/api/partner/${slug.value}/photo-sets/${line.value}`, { immediate: !!line.value, watch: [line] })
const set = computed(() => line.value ? one.value?.set ?? null : null)
const stateText = (s: PhotoSet) => !s.booked ? 'Cancelled: you can take yours back' : s.state === 'before' ? `The album opens on ${ghanaDate(s.opensOn)}` : s.state === 'open' ? `Open until ${ghanaDate(s.keptUntil)}` : 'The album has ended'
const thumb = (i: Item) => `/api/partner/${slug.value}/photo-sets/${line.value}/items/${i.id}?small=1`

const input = ref<HTMLInputElement | null>(null)
const progress = ref('')
const problems = ref<string[]>([])
async function add(e: Event) {
  const files = [...((e.target as HTMLInputElement).files ?? [])]
  if (!files.length) return
  problems.value = []
  const { readyItem } = await import('../../../../lib/memoriesMedia')
  let done = 0
  for (const f of files) {
    progress.value = `Adding ${done + 1} of ${files.length}…`
    try {
      const r = await readyItem(f, one.value!.limits)
      const form = new FormData()
      form.append('clientId', `p-${crypto.randomUUID()}`)
      form.append('file', r.file, 'item')
      if (r.small) form.append('small', r.small, 'small')
      if (r.takenAt) form.append('takenAt', r.takenAt)
      if (r.seconds != null) form.append('seconds', String(r.seconds))
      if (r.width) form.append('width', String(r.width))
      if (r.height) form.append('height', String(r.height))
      await $fetch(`/api/partner/${slug.value}/photo-sets/${line.value}/items`, { method: 'POST', body: form })
    }
    catch (err) {
      const x = err as { data?: { statusMessage?: string }, message?: string }
      problems.value.push(`${f.name}: ${x?.data?.statusMessage ?? x?.message ?? 'not added'}`)
    }
    done++
  }
  progress.value = ''
  if (input.value) input.value.value = ''
  await refresh()
  toast.add({ title: `${done - problems.value.length} of ${files.length} added` })
}

const taking = ref<Item | null>(null)
const busy = ref(false)
async function takeBack() {
  if (!taking.value) return
  busy.value = true
  try {
    await $fetch(`/api/partner/${slug.value}/photo-sets/${line.value}/items/${taking.value.id}`, { method: 'DELETE' })
    taking.value = null
    await refresh()
  }
  catch (err) {
    toast.add({ title: 'Not taken back', description: (err as { data?: { statusMessage?: string } })?.data?.statusMessage, color: 'error' })
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <UDashboardPanel id="partner-photos">
    <template #header>
      <UDashboardNavbar title="Photos for the group">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>
    <template #body>
      <div class="flex flex-col gap-4 max-w-2xl">
        <UAlert v-if="error" color="error" variant="subtle" title="Could not load your photo sets" :description="error.statusMessage || error.message" />
        <template v-else-if="!set">
          <p class="text-sm text-muted">
            Trips where you are the photographer: the group sees your photos and clips in their album, on a shelf of their own credited to you. You never see the group's own photos.
          </p>
          <p v-if="list && !list.sets.length" class="text-sm text-muted">
            No trips with photos yet. A stop shows here when its product delivers photos to the group's album and it was booked by a group.
          </p>
          <button v-for="s in list?.sets ?? []" :key="s.lineId" type="button" class="rounded-xl border border-default bg-elevated p-4 text-left flex flex-col gap-1" @click="router.push({ query: { line: s.lineId } })">
            <b>{{ s.label }} · {{ ghanaDate(s.onDate) }}</b>
            <span class="text-sm text-muted">{{ s.code }} · {{ stateText(s) }} · {{ s.count }} {{ s.count === 1 ? 'photo or clip' : 'photos and clips' }} from you</span>
          </button>
        </template>
        <template v-else>
          <ULink :to="{ query: {} }" class="text-sm font-bold text-primary">All your photo sets</ULink>
          <div>
            <h2 class="text-lg font-bold">{{ set.label }} · {{ ghanaDate(set.onDate) }}</h2>
            <p class="text-sm text-muted">{{ set.code }} · {{ stateText(set) }} · {{ one?.items.length ?? 0 }} from you (up to {{ one?.limits.partner ?? 200 }})</p>
          </div>
          <div v-if="one?.canChange && set.state === 'open' && set.booked" class="flex flex-wrap items-center gap-3">
            <UButton label="Add photos and clips" icon="i-lucide-image-plus" :loading="!!progress" @click="input?.click()" />
            <input ref="input" type="file" accept="image/*,video/*" multiple class="sr-only" aria-label="Choose photos and clips" @change="add">
            <span class="text-sm text-muted" role="status">{{ progress }}</span>
          </div>
          <p v-else-if="!one?.canChange" class="text-sm text-muted">Only your owners and admins can add or take back photos.</p>
          <ul v-if="problems.length" class="text-sm text-error list-disc pl-5">
            <li v-for="p in problems" :key="p">{{ p }}</li>
          </ul>
          <p class="text-sm text-muted">
            Photos are made smaller (2048 px on the long side) and lose their hidden details before they're sent. Clips up to 30 seconds and 40 MB. Taking one back deletes it for good, from the album too.
          </p>
          <ul v-if="one?.items.length" class="grid grid-cols-3 sm:grid-cols-4 gap-2">
            <li v-for="i in one.items" :key="i.id" class="flex flex-col gap-1">
              <img v-if="i.hasSmall" :src="thumb(i)" :alt="`${i.kind === 'clip' ? 'Clip' : 'Photo'} taken ${i.takenAt.slice(11, 16)}`" class="aspect-square w-full rounded-lg object-cover" width="160" height="160" loading="lazy">
              <span v-else class="aspect-square w-full rounded-lg bg-muted grid place-items-center text-xs text-muted">{{ i.kind === 'clip' ? 'Clip' : 'Photo' }}</span>
              <UButton v-if="one.canChange" label="Take back" size="xs" color="neutral" variant="outline" @click="taking = i" />
            </li>
          </ul>
        </template>
      </div>
      <UModal :open="!!taking" title="Take this back?" description="It is deleted for good, from the group's album too." @update:open="v => { if (!v) taking = null }">
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton label="Keep it" color="neutral" variant="ghost" @click="taking = null" />
            <UButton label="Take it back" color="error" :loading="busy" @click="takeBack" />
          </div>
        </template>
      </UModal>
    </template>
  </UDashboardPanel>
</template>
