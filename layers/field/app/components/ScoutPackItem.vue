<script setup lang="ts">
/**
 * One part of a pack (#1103, D444). Written answers are saved together;
 * a photo is kept the moment it is taken. Nothing here asks how to pay them:
 * a business gives its payout details itself, once it has joined.
 */
import { checkPack, emptyPack, noticeWords, PACK_BASES, PACK_DAYS, PACK_KINDS, PACK_LIMITS, PACK_MODES, PACK_OUTINGS, packItems, parseCedis, type FieldPhotoKind, type FieldPhotoView, type PackBasis, type PackFields, type PackItemKey, type PackKind, type PackMode, type PackOuting } from '../../shared/utils/packs'
import { checkGateWords } from '../../../gates/shared/utils/gate'
import type { ShownProspect } from '../../shared/utils/phoneQueue'
import type { ScoutHome } from '../utils/scoutStore'

const props = defineProps<{ item: PackItemKey, prospect: ShownProspect, home: ScoutHome, slug: string, /** A photo is being made ready */ taking: boolean }>()
const emit = defineEmits<{ close: [], save: [answers: Partial<PackFields>], photo: [file: Blob, kind: FieldPhotoKind, takenBy: string | null], off: [photo: FieldPhotoView] }>()

const pack = computed(() => props.prospect.pack ?? emptyPack(props.prospect.category))
const locked = computed(() => pack.value.status === 'submitted')
const label = computed(() => packItems(pack.value, props.prospect.photos, props.home.pack).find(i => i.key === props.item)!.label)
const start = pack.value

/* ---- what we'd sell ---- */
const kind = ref<PackKind | null>(start.kind)
const outing = ref<PackOuting | null>(start.outing)
const mode = ref<PackMode | null>(start.bookingMode)
/* ---- what they charge ---- */
type Line = { label: string, cedis: string, basis: PackBasis }
const line = (): Line => ({ label: '', cedis: '', basis: 'per_person' })
const lines = ref<Line[]>(start.rates.length ? start.rates.map(r => ({ label: r.label, cedis: String(r.pesewas / 100), basis: r.basis })) : [line()])
const included = ref(start.included.join('\n'))
const theirWords = ref(start.words ?? '')
/* ---- days, places, notice ---- */
const days = ref<number[]>([...start.days])
const places = ref<number | ''>(start.places ?? '')
const NOTICE = [0, 24, 48, 72, 168]
const notice = ref<number | ''>(start.noticeHours ?? '')
/* ---- where guests meet them: ScoutGate has the answers (#1307) ---- */
const gate = ref<Pick<PackFields, 'meeting' | 'meetingNote' | 'gate'>>({ meeting: start.meeting, meetingNote: start.meetingNote, gate: start.gate ?? null })
const gateProblem = ref<{ field: string, words: string } | null>(null)
watch(gate, () => { gateProblem.value = null })

const problem = ref('')
function answers(): Partial<Record<keyof PackFields, unknown>> | string {
  if (props.item === 'sell') return { kind: kind.value, outing: outing.value, bookingMode: mode.value }
  if (props.item === 'rates') {
    const used = lines.value.filter(l => l.label.trim() || String(l.cedis).trim())
    const bad = used.find(l => String(l.cedis).trim() && parseCedis(String(l.cedis)) == null)
    if (bad) return `Write the price for ${bad.label.trim() || 'each line'} as a number, like 150 or 150.50.`
    return { rates: used.map(l => ({ label: l.label, pesewas: parseCedis(String(l.cedis)) ?? 0, basis: l.basis })) }
  }
  if (props.item === 'included') return { included: included.value.split('\n') }
  if (props.item === 'words') return { words: theirWords.value }
  if (props.item === 'days') return { days: days.value, places: places.value === '' ? null : places.value }
  if (props.item === 'notice') return { noticeHours: notice.value === '' ? null : notice.value }
  // A landmark needs its before or after, and its side; without one, the pin alone is kept
  const g = gate.value.gate
  if (g?.landmark?.trim()) {
    const c = checkGateWords({ ...g, look: gate.value.meetingNote }, { road: true })
    if ('problem' in c) { gateProblem.value = { field: c.field, words: c.problem }; return c.problem }
  }
  return { ...gate.value, gate: g?.landmark?.trim() ? g : null }
}
function save() {
  const a = answers()
  const c = typeof a === 'string' ? { problem: a } : checkPack(a)
  problem.value = 'problem' in c ? c.problem : ''
  if ('problem' in c) return
  emit('save', c.fields)
}

/* ---- photos ---- */
const PHOTOS: Partial<Record<PackItemKey, { kind: FieldPhotoKind, help: string }>> = {
  photos: { kind: 'photo', help: 'What a guest would see: the place, the people at work, what they get.' },
  licence: { kind: 'licence', help: 'The whole paper, flat and in focus, so its dates can be read.' },
  insurance: { kind: 'insurance', help: 'The whole paper, flat and in focus, so its dates can be read.' }
}
const about = computed(() => PHOTOS[props.item])
const shots = computed(() => props.prospect.photos.filter(p => p.kind === about.value?.kind))
const most = computed(() => about.value?.kind === 'photo' ? props.home.pack.mostPhotos : props.home.pack.mostPapers)
const by = ref<'me' | 'them'>('me')
const taker = ref('')
function pick(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || !about.value) return
  problem.value = ''
  const takenBy = about.value.kind === 'photo' && by.value === 'them' ? taker.value.replace(/\s+/g, ' ').trim() : null
  if (takenBy === '') { problem.value = 'Say who took it first.'; return }
  emit('photo', file, about.value.kind, takenBy)
}
</script>

<template>
  <form class="page" novalidate @submit.prevent="save" @input="problem = ''">
    <header class="bar">
      <button type="button" class="icon" aria-label="Back to the pack" @click="emit('close')"><ScoutIcon name="back" /></button>
      <h1 tabindex="-1">{{ label }} <span class="sub">{{ prospect.name }}</span></h1>
    </header>
    <p v-if="locked" class="card">You've sent this pack. Take it back to change it.</p>

    <template v-if="item === 'sell'">
      <fieldset :disabled="locked">
        <legend>What would a guest buy?</legend>
        <div class="choices">
          <label v-for="(words, key) in PACK_KINDS" :key="key" class="choice" :class="{ on: kind === key }"><input v-model="kind" type="radio" name="kind" :value="key" class="sr-only">{{ words }}</label>
        </div>
        <p v-if="kind === 'other'" class="card mt">We can't sell this yet. Write what it is in the note on their page: we read every one.</p>
      </fieldset>
      <fieldset :disabled="locked">
        <legend>Is it on the water, or a tour?</legend>
        <div class="choices is-three">
          <label v-for="(words, key) in PACK_OUTINGS" :key="key" class="choice" :class="{ on: outing === key }"><input v-model="outing" type="radio" name="outing" :value="key" class="sr-only">{{ words }}</label>
        </div>
        <p v-if="home.pack.papers === 'water_tour'" class="sub mt">For either one we need photos of their licence and insurance.</p>
      </fieldset>
      <fieldset :disabled="locked">
        <legend>How would it be booked?</legend>
        <div class="choices">
          <label v-for="(m, key) in PACK_MODES" :key="key" class="choice" :class="{ on: mode === key }"><input v-model="mode" type="radio" name="mode" :value="key" class="sr-only"><span class="grow">{{ m.label }}<span class="sub">{{ m.help }}</span></span></label>
        </div>
      </fieldset>
    </template>

    <template v-else-if="item === 'rates'">
      <p class="sub">What they charge a guest today, in Ghana cedis. One line for each price they have.<template v-if="pack.bookingMode === 'quote'"> Their price changes each time, so write where it starts and what for, like "From, for 4 people".</template></p>
      <fieldset v-for="(l, i) in lines" :key="i" class="card rate" :disabled="locked">
        <legend class="sr-only">Price {{ i + 1 }}</legend>
        <label class="field"><span>What for</span><input v-model="l.label" type="text" autocomplete="off" :maxlength="PACK_LIMITS.rateLabel" placeholder="Adult"></label>
        <div class="two">
          <label class="field"><span>GH₵</span><input v-model="l.cedis" type="text" inputmode="decimal" autocomplete="off"></label>
          <label class="field"><span>For</span><select v-model="l.basis"><option v-for="(words, key) in PACK_BASES" :key="key" :value="key">{{ words }}</option></select></label>
        </div>
        <button v-if="lines.length > 1 && !locked" type="button" class="link" :aria-label="`Take it off: price ${i + 1}`" @click="lines.splice(i, 1)">Take it off</button>
      </fieldset>
      <button v-if="lines.length < PACK_LIMITS.rates && !locked" type="button" class="wide" @click="lines.push(line())"><ScoutIcon name="plus" />Another price</button>
    </template>

    <label v-else-if="item === 'included'" class="field is-top"><span>What does a guest get for that?</span><span class="sub">One on each line: a guide, life jackets, a drink.</span><textarea v-model="included" rows="7" :disabled="locked" /></label>

    <label v-else-if="item === 'words'" class="field is-top"><span>What happens there, as they tell it?</span><span class="sub">Ask them to walk you through it, start to end: what a guest does, how long it takes, what to bring or wear. Write what they say, or say it into your keyboard's microphone. No recording is kept. Leave out names and phone numbers.</span><textarea v-model="theirWords" rows="10" :maxlength="PACK_LIMITS.words" :disabled="locked" /></label>

    <template v-else-if="item === 'days'">
      <fieldset :disabled="locked">
        <legend>Which days?</legend>
        <div class="week">
          <label v-for="[d, short] in PACK_DAYS" :key="d" class="choice" :class="{ on: days.includes(d) }"><input v-model="days" type="checkbox" :value="d" class="sr-only">{{ short }}</label>
        </div>
      </fieldset>
      <label class="field is-top"><span>How many can they take each time?</span><input v-model.number="places" type="number" inputmode="numeric" min="1" :max="PACK_LIMITS.places" :disabled="locked"></label>
    </template>

    <template v-else-if="item === 'notice'">
      <fieldset :disabled="locked">
        <legend>How long before must a guest book?</legend>
        <div class="choices">
          <label v-for="n in NOTICE" :key="n" class="choice" :class="{ on: notice === n }"><input v-model="notice" type="radio" name="notice" :value="n" class="sr-only">{{ n === 168 ? '1 week' : noticeWords(n) }}</label>
        </div>
      </fieldset>
      <label class="field"><span>Or in hours</span><input v-model.number="notice" type="number" inputmode="numeric" min="0" :max="PACK_LIMITS.noticeHours" :disabled="locked"></label>
    </template>

    <template v-else-if="item === 'meeting'">
      <ScoutGate v-model="gate" :pack="start" :prospect="prospect" :slug="slug" :locked="locked" :taking="taking" :problem="gateProblem" @photo="f => emit('photo', f, 'gate', null)" @off="p => emit('off', p)" />
    </template>

    <template v-else-if="about">
      <p class="sub">{{ about.help }}</p>
      <ul v-if="shots.length" class="shots">
        <li v-for="(p, i) in shots" :key="p.id">
          <ScoutPhoto :slug="slug" :prospect="prospect.id" :photo="p" :alt="`${label} ${i + 1}`" />
          <span v-if="p.kind === 'photo'" class="sub">{{ p.takenBy ? `By ${p.takenBy}` : 'You took it' }}</span>
          <button v-if="!locked" type="button" class="link" :aria-label="`Take it off: ${label.toLowerCase()} ${i + 1}`" @click="emit('off', p)">Take it off</button>
        </li>
      </ul>
      <template v-if="!locked && shots.length < most">
        <fieldset v-if="about.kind === 'photo'">
          <legend>Who took it?</legend>
          <div class="two">
            <label class="choice" :class="{ on: by === 'me' }"><input v-model="by" type="radio" name="by" value="me" class="sr-only">I did</label>
            <label class="choice" :class="{ on: by === 'them' }"><input v-model="by" type="radio" name="by" value="them" class="sr-only">Someone else</label>
          </div>
          <label v-if="by === 'them'" class="field"><span>Their name</span><input v-model="taker" type="text" autocomplete="off" autocapitalize="words" :maxlength="PACK_LIMITS.takenBy"></label>
        </fieldset>
        <div class="choices">
          <label class="wide"><ScoutIcon name="camera" />{{ taking ? 'Keeping it…' : 'Take a photo' }}<input type="file" accept="image/*" capture="environment" class="sr-only" :disabled="taking" @change="pick"></label>
          <label class="wide">Choose one from the phone<input type="file" accept="image/*" class="sr-only" :disabled="taking" @change="pick"></label>
        </div>
      </template>
      <p v-else-if="!locked" class="sub">That's {{ most }}, the most there can be.</p>
    </template>

    <div class="dock">
      <p v-if="problem && !gateProblem" class="problem" role="alert">{{ problem }}</p>
      <button v-if="about || locked" type="button" class="big" @click="emit('close')">Done</button>
      <button v-else type="submit" class="big">Save</button>
    </div>
  </form>
</template>

<style scoped>
.is-three { grid-template-columns: repeat(3, 1fr); }
.is-three .choice, .week .choice { justify-content: center; padding-inline: 0.25rem; text-align: center; font-size: 0.9375rem; }
.week { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0.5rem; }
.rate { display: grid; gap: 0.75rem; }
.rate .field { margin-top: 0; }
.rate .link { justify-self: start; }
.shots { display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem; }
.shots li { display: grid; justify-items: start; align-content: start; gap: 0.125rem; }
</style>
