<script setup lang="ts">
/**
 * Look around before you book (#137, D287): the places at this venue a guest
 * can turn round in, as small cards. The viewer, its graphics and the big
 * photos load only when one is tapped. Every card says what it really is
 * (360°, a panorama, a wide photo). Guest page: no Nuxt UI.
 */
import { sceneKind, type Scene } from '../../shared/utils/scenes'

const props = defineProps<{ scenes: Scene[], label: string }>()
const open = ref<number | null>(null)
const used = ref(false)
function show (i: number) {
  used.value = true
  open.value = i
}
const cards = computed(() => props.scenes.map(s => ({ ...s, kind: sceneKind(s.spread) })))
</script>

<template>
  <section class="mt-8" aria-labelledby="look-h">
    <h2 id="look-h" class="font-heading text-2xl">Look around before you book</h2>
    <p class="mt-1 text-sm text-theme-muted">Drag, or tilt your phone.</p>
    <ul class="look-cards mt-3">
      <li v-for="(s, i) in cards" :key="s.src">
        <button type="button" class="look-card" @click="show(i)">
          <span class="look-pic"><ProductPhoto :photo="s" sizes="(min-width: 640px) 16rem, 50vw" decorative /><span class="look-kind">{{ s.kind }}</span></span>
          <span class="mt-1.5 block text-sm font-semibold"><span class="sr-only">Look around: </span>{{ s.name }}</span>
        </button>
      </li>
    </ul>
    <LazyLookAroundViewer v-if="used" v-model:index="open" :scenes="scenes" :label="label" />
  </section>
</template>

<style scoped>
.look-cards { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.75rem; list-style: none; margin-bottom: 0; padding: 0; }
@media (min-width: 640px) { .look-cards { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
.look-card { display: block; width: 100%; text-align: left; }
.look-pic { position: relative; display: block; aspect-ratio: 16 / 11; overflow: hidden; border-radius: var(--ds-radius-l); background: var(--ds-surface-muted); }
.look-kind { position: absolute; left: 0.5rem; bottom: 0.5rem; padding: 0.1875rem 0.625rem; border-radius: 999px; background: rgb(17 17 17 / 0.8); color: #fff; font-size: 0.75rem; font-weight: 700; }
.look-card:focus-visible { outline: 3px solid var(--ds-focus); outline-offset: 3px; border-radius: var(--ds-radius-l); }
</style>
