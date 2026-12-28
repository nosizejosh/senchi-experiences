<script setup lang="ts">
/** A prospect's pack (#1103, D444): every part, what is there and what is missing. One button always does the next thing; it is sent once nothing is missing */
import { emptyPack, packItems, type PackItemKey } from '../../shared/utils/packs'
import type { ShownProspect } from '../../shared/utils/phoneQueue'
import type { ScoutHome } from '../utils/scoutStore'

const props = defineProps<{ prospect: ShownProspect, home: ScoutHome, today: string }>()
const emit = defineEmits<{ close: [], open: [key: PackItemKey], send: [], back: [] }>()
const pack = computed(() => props.prospect.pack ?? emptyPack(props.prospect.category))
const items = computed(() => packItems(pack.value, props.prospect.photos, props.home.pack))
const needed = computed(() => items.value.filter(i => i.needed))
const done = computed(() => needed.value.filter(i => i.done).length)
const next = computed(() => needed.value.find(i => !i.done))
const sent = computed(() => pack.value.status === 'submitted')
const no = computed(() => props.prospect.status === 'declined')
</script>

<template>
  <div class="page">
    <header class="bar">
      <button type="button" class="icon" aria-label="Back" @click="emit('close')"><ScoutIcon name="back" /></button>
      <h1 tabindex="-1">The pack <span class="sub">{{ prospect.name }}</span></h1>
    </header>

    <section class="top" aria-label="How far it is">
      <p v-if="sent"><b>Sent to us {{ agoWords(pack.submittedAt!, today) }}.</b> <span class="sub">Nothing can be changed until you take it back.</span></p>
      <template v-else>
        <p id="far"><b>{{ done }} of {{ needed.length }} there</b></p>
        <div class="meter" role="progressbar" aria-labelledby="far" :aria-valuenow="done" aria-valuemin="0" :aria-valuemax="needed.length"><span :style="{ width: `${needed.length ? done / needed.length * 100 : 100}%` }" /></div>
        <p v-if="pack.kind === 'other'" class="sub">We can't sell this kind of thing yet, so it can't be sent. What you write here is still kept.</p>
      </template>
    </section>

    <ul class="list">
      <li v-for="i in items" :key="i.key">
        <button type="button" class="row" @click="emit('open', i.key)">
          <span class="mark" :class="{ on: i.done }"><ScoutIcon v-if="i.done" name="check" /></span>
          <span class="grow"><b>{{ i.label }} <span v-if="!i.needed" class="opt">if they have it</span></b><span class="sub">{{ i.words }}</span></span>
          <span class="sr-only">{{ i.done ? 'There' : i.needed ? 'Missing' : 'Not there' }}</span>
          <ScoutIcon name="next" class="go" />
        </button>
      </li>
    </ul>

    <div class="dock">
      <button v-if="sent" type="button" class="wide" @click="emit('back')">Take it back</button>
      <button v-else-if="next" type="button" class="big" @click="emit('open', next.key)">Next: {{ next.label.toLowerCase() }}</button>
      <template v-else>
        <p v-if="no" class="problem">They said no. If that changed, log a visit first.</p>
        <button type="button" class="big" :disabled="no" @click="emit('send')">Send the pack</button>
      </template>
    </div>
  </div>
</template>

<style scoped>
.top { display: grid; gap: 0.5rem; }
.mark { flex: none; display: grid; place-items: center; width: 1.75rem; height: 1.75rem; border: 2px solid var(--ds-line-strong); border-radius: 999px; font-size: 1rem; }
.mark.on { border-color: var(--ds-success); background: var(--ds-success); color: var(--ds-surface-raised); }
</style>
