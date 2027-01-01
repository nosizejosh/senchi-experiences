<script setup lang="ts">
/** The pack's photos for its draft product (#1266, D490): which go on, in what order, and what each shows. Only ones we may use can be chosen */
import { PHOTO_ALT_MAX, PHOTO_ALT_MIN } from '../../../catalogue/shared/utils/listingPhoto'
import type { PhotoChoice } from '../../shared/utils/verifyPhotos'
import type { VerifyPage } from '../../server/utils/verify'

const props = defineProps<{ offer: NonNullable<VerifyPage['offer']>, name: string, /** Somebody tried to save: say what is missing */ tried: boolean }>()
const chosen = defineModel<PhotoChoice[]>({ required: true })
const at = (id: string) => chosen.value.findIndex(c => c.id === id)
const full = computed(() => chosen.value.length >= props.offer.most)
const pick = (id: string, on: boolean) => { chosen.value = on ? [...chosen.value, { id, alt: '' }] : chosen.value.filter(c => c.id !== id) }
const say = (id: string, alt: string) => { chosen.value = chosen.value.map(c => c.id === id ? { id, alt } : c) }
</script>

<template>
  <section class="space-y-3 rounded-lg border border-default p-4" aria-labelledby="pack-photos">
    <div>
      <h3 id="pack-photos" class="font-medium text-highlighted">Photos from the pack</h3>
      <p class="text-sm text-muted">Up to {{ offer.most }}. The first you tick is the cover. Guests see them once it is on sale, so ask anyone who is in one. Say what each shows, for guests who can't see it.</p>
    </div>
    <UAlert v-if="offer.notPhotographed" color="warning" variant="subtle" title="Not to be photographed there" :description="offer.notPhotographed" />
    <p v-if="!offer.photos.length" class="text-sm text-muted">The pack has none.</p>
    <ul class="space-y-3">
      <li v-for="(p, i) in offer.photos" :key="p.id" class="flex gap-3">
        <a :href="`/api/admin/scouts/photos/${p.id}`" target="_blank" rel="noopener" class="shrink-0"><img :src="`/api/admin/scouts/photos/${p.id}`" :alt="`Photo ${i + 1} of ${name}. Opens large in a new tab`" loading="lazy" class="size-20 rounded-md bg-muted object-cover"></a>
        <div class="min-w-0 flex-1 space-y-2">
          <UCheckbox :model-value="at(p.id) >= 0" :label="at(p.id) === 0 ? `Photo ${i + 1}, the cover` : `Photo ${i + 1}`" :disabled="!!p.no || (full && at(p.id) < 0)" @update:model-value="v => pick(p.id, v === true)" />
          <p class="text-sm text-muted">{{ p.no ?? (p.takenBy ? `${p.takenBy} took it. The atlas has a yes for photos of this place: check that it is theirs.` : 'The scout took it.') }}</p>
          <UFormField v-if="at(p.id) >= 0" :label="`What photo ${i + 1} shows`" :error="tried && chosen[at(p.id)]!.alt.trim().length < PHOTO_ALT_MIN ? 'Say what it shows.' : undefined">
            <UInput :model-value="chosen[at(p.id)]!.alt" :maxlength="PHOTO_ALT_MAX" placeholder="Two people in a canoe at sunrise" class="w-full" @update:model-value="v => say(p.id, String(v))" />
          </UFormField>
        </div>
      </li>
    </ul>
  </section>
</template>
