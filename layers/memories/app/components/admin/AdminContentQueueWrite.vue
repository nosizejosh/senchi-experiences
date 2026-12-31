<script setup lang="ts">
/**
 * What a person says about a picture before the Growth desk writes for it
 * (#1101, D512, D513): what is in it, who can be recognised, and whether AI
 * was used. For a guest's photo or a new partner's launch kit. Nothing is
 * chosen for them: each answer is a statement somebody made.
 */
import { PICTURE_MADE, PICTURE_MADE_WORDS, type PictureMade } from '../../../shared/utils/contentQueue'
import type { ContentQueuePage } from '../../../server/utils/contentQueue'

const props = defineProps<{ photo?: ContentQueuePage['photos'][number], partner?: ContentQueuePage['partners'][number] }>()
const emit = defineEmits<{ done: [id: string], close: [] }>()
const toast = useToast()
const shows = ref('')
const people = ref<'none' | 'agreed'>()
const where = ref('')
const made = ref<PictureMade>()
const productId = ref(props.partner?.products.find(p => p.photos.length)?.id ?? props.partner?.products[0]?.id)
const product = computed(() => props.partner?.products.find(p => p.id === productId.value))
const picture = ref<string>()
watch(product, (p) => { picture.value = p?.photos[0]?.id }, { immediate: true })
const madeItems = computed(() => PICTURE_MADE.filter(m => !(props.photo?.ai && m === 'camera')).map(m => ({ value: m, label: PICTURE_MADE_WORDS[m] })))
const peopleItems = [
  { value: 'none', label: 'Nobody can be recognised', description: 'No face, and nothing else that says who it is.' },
  { value: 'agreed', label: 'Everyone who can be recognised has agreed in writing', description: 'For a child, a parent has.' }
]
const ready = computed(() => made.value && (props.partner ? picture.value : shows.value.trim().length >= 10 && people.value && (people.value === 'none' || where.value.trim().length >= 5)))
const busy = ref(false)
const problem = ref('')
async function write() {
  busy.value = true
  problem.value = ''
  try {
    const { id } = props.partner
      ? await $fetch<{ id: string }>('/api/admin/content-queue/kits', { method: 'POST', body: { partner: props.partner.id, product: productId.value, photo: picture.value, made: made.value } })
      : await $fetch<{ id: string }>(`/api/admin/content-queue/photos/${props.photo!.id}/draft`, { method: 'POST', body: { shows: shows.value, people: people.value, ...(people.value === 'agreed' ? { peopleWhere: where.value } : {}), made: made.value } })
    toast.add({ title: 'Written', description: 'Read it, change what you like, then approve it.', color: 'success' })
    emit('done', id)
  }
  catch (e) {
    problem.value = (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? 'Try again in a moment.'
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <form class="space-y-5" @submit.prevent="write">
    <template v-if="photo">
      <img :src="`/api/admin/content-queue/photos/${photo.id}`" alt="The photo you are writing about" class="max-h-80 w-full rounded-lg bg-elevated object-contain">
      <p v-if="photo.ai" class="text-sm">Whoever added it says AI was used to make or change it.</p>
      <UFormField label="What is in the picture" help="The desk can't see it, so this is all it knows. No names." required><UTextarea v-model="shows" class="w-full" :rows="2" :maxlength="300" autoresize placeholder="Two people from behind at the rail of a boat, green hills across the water" /></UFormField>
      <URadioGroup v-model="people" legend="Who can be recognised" :items="peopleItems" required />
      <UFormField v-if="people === 'agreed'" label="Where the written agreements are kept" help="So anyone can find them later. No phone numbers or emails." required><UInput v-model="where" class="w-full" :maxlength="200" placeholder="Drive, Photo agreements, March 2027" /></UFormField>
    </template>
    <template v-else-if="partner">
      <UFormField v-if="partner.products.length > 1" label="What the kit is about"><USelect v-model="productId" :items="partner.products.map(p => ({ value: p.id, label: p.name }))" class="w-full" /></UFormField>
      <p v-else class="text-sm">About <b>{{ product?.name }}</b>.</p>
      <fieldset v-if="product?.photos.length" class="space-y-2">
        <legend class="text-sm font-medium text-highlighted">The picture</legend>
        <div class="grid grid-cols-3 gap-2">
          <label v-for="p in product.photos" :key="p.id" class="cursor-pointer rounded-lg border-2 p-0.5 has-focus-visible:outline-2 has-focus-visible:outline-primary" :class="picture === p.id ? 'border-primary' : 'border-transparent'">
            <input v-model="picture" type="radio" name="picture" :value="p.id" class="sr-only">
            <img :src="p.src" :alt="p.alt" class="aspect-square w-full rounded-md object-cover">
          </label>
        </div>
      </fieldset>
      <p v-else class="text-sm text-muted">It has no photo the partner uploaded. A photo by link can't be in a kit: ask them to upload one in Experiences.</p>
    </template>
    <URadioGroup v-model="made" legend="Was AI used on the picture?" :items="madeItems" required />
    <p class="text-sm text-muted">Where AI was used, the file's name and everything you copy say so.</p>
    <p v-if="problem" role="alert" class="text-sm text-error">{{ problem }}</p>
    <p v-if="busy" role="status" class="text-sm text-muted">Writing. It can take a minute.</p>
    <div class="flex justify-end gap-2">
      <UButton label="Back" color="neutral" variant="ghost" :disabled="busy" @click="emit('close')" />
      <UButton type="submit" label="Write the words" :disabled="!ready" :loading="busy" />
    </div>
  </form>
</template>
