<script setup lang="ts">
/**
 * The photos of one listing, on the partner's form (#744, D324): add from the
 * phone, say what each shows, choose the cover, take one off. A photo is sent
 * as soon as it's chosen, and is on the listing once the form is saved. The
 * phone's own picker opens on the tap, so the page carries no file field.
 */
import type { ProductPhoto } from '../../shared/utils/photos'
import { LISTING_PHOTO_ACCEPT, LISTING_PHOTO_MAX_BYTES, LISTING_PHOTO_WORDS, PHOTO_ALT_MAX, PHOTO_ALT_MIN } from '../../shared/utils/listingPhoto'
import { fetchProblem } from '../../../booking/shared/utils/staff'

const props = defineProps<{ upload: string, editable: boolean, tried: boolean }>()
const photos = defineModel<ProductPhoto[]>({ required: true })
const busy = ref(false)
const problem = ref('')
const said = ref('')
const list = useTemplateRef<HTMLUListElement>('list')

function choose() {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = LISTING_PHOTO_ACCEPT
  // In the page while it's open: some phones ignore a picker that isn't
  input.hidden = true
  input.addEventListener('change', () => {
    const file = input.files?.[0]
    input.remove()
    if (file) add(file)
  })
  input.addEventListener('cancel', () => input.remove())
  document.body.append(input)
  input.click()
}

async function add(file: File) {
  problem.value = ''
  if (file.size > LISTING_PHOTO_MAX_BYTES) {
    problem.value = LISTING_PHOTO_WORDS.size
    return
  }
  busy.value = true
  try {
    const body = new FormData()
    body.append('file', file)
    const { src } = await $fetch<{ src: string }>(props.upload, { method: 'POST', body })
    photos.value = [...photos.value, { src, alt: '' }]
    said.value = `Photo ${photos.value.length} added. Say what it shows.`
    await nextTick()
    list.value?.querySelector<HTMLInputElement>('li:last-child input')?.focus()
  }
  catch (e) {
    problem.value = fetchProblem(e).status ? fetchProblem(e).message : 'It didn\'t arrive. Check your signal and try again.'
  }
  finally {
    busy.value = false
  }
}
const say = (i: number, alt: string) => { photos.value = photos.value.map((p, n) => n === i ? { ...p, alt } : p) }
function cover(i: number) {
  photos.value = [photos.value[i]!, ...photos.value.filter((_, n) => n !== i)]
  said.value = `Photo ${i + 1} is the cover now.`
}
function takeOff(i: number) {
  photos.value = photos.value.filter((_, n) => n !== i)
  said.value = `Photo ${i + 1} taken off.`
}
</script>

<template>
  <section class="flex flex-col gap-3" aria-labelledby="listing-photos">
    <div>
      <h2 id="listing-photos" class="text-sm font-medium">
        Photos
      </h2>
      <p class="text-sm text-muted">
        {{ editable ? `Up to ${MAX_PHOTOS}, the cover first. Use photos you took or may use, and ask anyone in them. Where a photo was taken is removed from the file.` : 'The first is the cover.' }}
      </p>
    </div>
    <ul v-if="photos.length" ref="list" class="flex flex-col gap-3">
      <li v-for="(p, i) in photos" :key="p.src" class="flex gap-3 rounded-xl border border-default p-3">
        <img :src="photoSrc(p.src, 480)" alt="" class="size-24 shrink-0 rounded-lg bg-elevated object-cover">
        <div class="flex min-w-0 flex-1 flex-col gap-2">
          <UFormField :label="i === 0 ? 'Cover: what does it show?' : `Photo ${i + 1}: what does it show?`" :name="`photo-${i}`" :error="tried && p.alt.trim().length < PHOTO_ALT_MIN ? 'Say what it shows.' : undefined">
            <UInput :model-value="p.alt" :maxlength="PHOTO_ALT_MAX" :disabled="!editable" placeholder="Guests on the ridge at sunrise" class="w-full" @update:model-value="v => say(i, String(v))" />
          </UFormField>
          <div v-if="editable" class="flex flex-wrap gap-2">
            <UButton v-if="i > 0" size="sm" label="Make it the cover" color="neutral" variant="outline" :aria-label="`Make it the cover: photo ${i + 1}`" @click="cover(i)" />
            <UButton size="sm" label="Take it off" color="neutral" variant="ghost" :aria-label="`Take it off: photo ${i + 1}`" @click="takeOff(i)" />
          </div>
        </div>
      </li>
    </ul>
    <p v-else-if="!editable" class="text-sm">
      None.
    </p>
    <div v-if="editable && photos.length < MAX_PHOTOS">
      <UButton icon="i-lucide-image-plus" :label="busy ? 'Adding it…' : 'Add a photo'" color="neutral" variant="outline" :loading="busy" @click="choose" />
    </div>
    <p v-if="problem" class="text-sm text-error" role="alert">
      {{ problem }}
    </p>
    <p class="sr-only" role="status">
      {{ said }}
    </p>
  </section>
</template>
