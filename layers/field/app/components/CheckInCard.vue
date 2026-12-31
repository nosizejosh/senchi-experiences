<script setup lang="ts">
/** Whether they are out (#1108, D496), at the top of the list. It never says somebody would look for them before we know they are out, nor that they are back before we know that */
import { timeWords } from '../../shared/utils/checkIns'
import type { FieldShown } from '../../shared/utils/phoneQueue'

const props = defineProps<{ shown: FieldShown, on: boolean, graceMinutes: number }>()
defineEmits<{ in: [], out: [id: string] }>()
const now = ref(new Date())
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => { timer = setInterval(() => { now.value = new Date() }, 20_000) })
onBeforeUnmount(() => clearInterval(timer))
const c = computed(() => props.shown.checkIn)
const late = computed(() => !!c.value && Date.parse(c.value.backBy) < now.value.getTime())
const calledAt = (backBy: string) => timeWords(new Date(Date.parse(backBy) + props.graceMinutes * 60_000).toISOString(), now.value)
</script>

<template>
  <section v-if="c" class="card" :class="{ late }">
    <h2>{{ late ? `You said back by ${timeWords(c.backBy, now)}` : `You're out until ${timeWords(c.backBy, now)}` }}</h2>
    <p class="sub">{{ c.going }}</p>
    <p v-if="c.waiting" class="problem" role="status">Not sent yet, so nobody knows you are out. It goes when there is signal.</p>
    <p v-else-if="late" class="sub">Whoever is on duty is called at {{ calledAt(c.backBy) }} if you haven't checked out.</p>
    <button type="button" class="big mt" @click="$emit('out', c.id)"><ScoutIcon name="check" />I'm back: check out</button>
    <button v-if="on" type="button" class="wide mt" @click="$emit('in')">Staying longer: check in again</button>
  </section>
  <template v-else>
    <section v-if="shown.leaving" class="card" role="status">
      <h2>You checked out</h2>
      <p class="problem">Not sent yet. If it hasn't gone by {{ calledAt(shown.leaving.backBy) }}, whoever is on duty is called.</p>
    </section>
    <button v-if="on" type="button" class="card in" @click="$emit('in')">
      <span class="tile"><ScoutIcon name="out" /></span>
      <span class="grow"><b>Check in for today</b><span class="sub">Say where you're going and when you'll be back</span></span>
      <ScoutIcon name="next" class="go" />
    </button>
  </template>
</template>

<style scoped>
.in { display: flex; align-items: center; gap: 0.875rem; width: 100%; text-align: left; }
.late { border: 2px solid var(--ds-danger); }
</style>
