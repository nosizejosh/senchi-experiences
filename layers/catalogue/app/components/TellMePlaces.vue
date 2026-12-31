<script setup lang="ts">
/**
 * Up to three towns under a Tell me box while a place is being typed (#1270,
 * D470, board E2). From our own list, on the phone: loaded after three letters
 * of a place, and nothing typed is sent. Picking one finishes the words.
 */
import { placesFor } from '../lib/placeSaid'
import PlaceRow from './PlaceRow.vue'

const props = defineProps<{ words: string, typed: string }>()
const emit = defineEmits<{ pick: [words: string] }>()
/** Nothing to offer once the name is whole */
const found = computed(() => placesFor(props.words, props.typed).filter((p, _, all) => all.length > 1 || p.name.toLowerCase() !== props.typed.trim().toLowerCase()))
</script>

<template>
  <div v-if="found.length" class="mt-2 max-w-xl rounded-ds-l border border-ds-line bg-ds-surface-raised px-4 py-1" role="group" aria-label="Places" data-tell-places>
    <PlaceRow v-for="p in found" :key="p.name" class="last:border-b-0" :name="p.name" :line="p.region" kind="town" :typed="typed" @click="emit('pick', p.words)" />
  </div>
</template>
