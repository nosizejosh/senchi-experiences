<script setup lang="ts">
/** Report a problem (#1108, D495): what about, how urgent, a note or a photo. Kept on the phone, and sent before anything else that waits. Where they are only when they tap to share it */
import { checkReport, REPORT_KINDS, REPORT_LIMITS, REPORT_URGENCY, type FieldHome, type FieldReportInput, type ReportKind, type ReportUrgency } from '../../shared/utils/fieldReports'
import type { Pin } from '../../shared/utils/scouts'

defineProps<{ field: FieldHome }>()
const emit = defineEmits<{ save: [report: Omit<FieldReportInput, 'photo'>, photo: Blob | null, /** They shared where they are, and the phone didn't say in time */ unfound: boolean], close: [] }>()
const kinds = Object.entries(REPORT_KINDS) as Array<[ReportKind, { label: string, help: string }]>
const urgencies = Object.entries(REPORT_URGENCY) as Array<[ReportUrgency, string]>
const kind = ref<ReportKind | ''>('')
const urgency = ref<ReportUrgency | ''>('')
const note = ref('')
const problem = ref('')

const photo = shallowRef<Blob | null>(null)
const shown = ref('')
let making: Promise<void> = Promise.resolve()
function choose(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  problem.value = ''
  making = smallerPhoto(file).then((small) => {
    drop()
    photo.value = small
    shown.value = URL.createObjectURL(small)
  }).catch(() => { problem.value = 'That photo didn\'t open. Take it again.' })
}
function drop() {
  if (shown.value) URL.revokeObjectURL(shown.value)
  shown.value = ''
  photo.value = null
}
onBeforeUnmount(drop)

const where = shallowRef<Pin | null>(null)
const finding = ref(false)
const unfound = ref(false)
let looking: Promise<void> = Promise.resolve()
const share = () => { looking = find() }
async function find() {
  finding.value = true
  unfound.value = false
  where.value = await whereAmI()
  unfound.value = !where.value
  finding.value = false
}

// One report however often it is tapped
const id = crypto.randomUUID()
// Sent while the phone still looks for them: it goes when it has, or at a second tap without
const sending = ref(false)
let skip = () => {}
async function save() {
  if (sending.value) return skip()
  await making
  const r = { id, kind: kind.value as ReportKind, urgency: urgency.value as ReportUrgency, note: note.value.trim() || null, at: new Date().toISOString(), where: null }
  const checked = checkReport({ ...r, photo: !!photo.value })
  if ('problem' in checked) { problem.value = checked.problem; return }
  if (finding.value) {
    sending.value = true
    await Promise.race([looking, new Promise<void>((go) => { skip = go })])
    sending.value = false
  }
  emit('save', { ...r, ...checked.fields, where: where.value }, photo.value, !where.value && (finding.value || unfound.value))
}
</script>

<template>
  <form class="page" novalidate @submit.prevent="save" @input="problem = ''">
    <header class="bar">
      <button type="button" class="icon" aria-label="Back" @click="emit('close')"><ScoutIcon name="back" /></button>
      <h1 tabindex="-1">Report a problem</h1>
    </header>
    <fieldset>
      <legend>What is it about?</legend>
      <div class="choices">
        <label v-for="[key, k] in kinds" :key="key" class="choice" :class="{ on: kind === key }"><input v-model="kind" type="radio" name="kind" :value="key" class="sr-only"><span class="grow"><b>{{ k.label }}</b><span class="sub">{{ k.help }}</span></span></label>
      </div>
    </fieldset>
    <section v-if="kind === 'safety'" class="card first" aria-labelledby="ring-first">
      <h2 id="ring-first">If someone is hurt, ring first</h2>
      <FieldNumbers :numbers="field.emergency" />
      <p class="sub mt">Then send this: whoever is on duty is called as soon as it leaves your phone. The rest can stay empty.</p>
    </section>
    <fieldset v-else-if="kind">
      <legend>How urgent is it?</legend>
      <div class="choices">
        <label v-for="[key, label] in urgencies" :key="key" class="choice" :class="{ on: urgency === key }"><input v-model="urgency" type="radio" name="urgency" :value="key" class="sr-only">{{ label }}</label>
      </div>
    </fieldset>
    <template v-if="kind">
      <label class="field is-top"><span>What happened? <span class="opt">{{ kind === 'safety' ? 'if you can' : 'or take a photo' }}</span></span><textarea v-model="note" rows="4" :maxlength="REPORT_LIMITS.note" /><span class="sub">Leave out names, and anything about someone's health.</span></label>
      <div class="more">
        <div v-if="shown" class="shot"><img :src="shown" alt="The photo you took"><button type="button" class="link" @click="drop">Take it off</button></div>
        <label v-else class="wide"><ScoutIcon name="camera" />Take a photo<input type="file" accept="image/*" capture="environment" class="sr-only" @change="choose"></label>
        <div v-if="where" class="wide is-set"><ScoutIcon name="check" /><span>Where you are goes with it</span><button type="button" class="link" @click="where = null">Take it off</button></div>
        <button v-else type="button" class="wide" :disabled="finding" @click="share"><ScoutIcon name="locate" />{{ finding ? 'Finding you…' : 'Share where I am' }}</button>
        <p v-if="unfound" class="problem" role="status">Your phone didn't say where you are. You can send it without.</p>
        <p class="sub">Where you are is sent only if you share it, and deleted after {{ field.locationDays }} {{ field.locationDays === 1 ? 'day' : 'days' }}.</p>
      </div>
    </template>
    <div class="dock">
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      <p v-if="sending" class="sub" role="status">It goes as soon as your phone says where you are.</p>
      <button type="submit" class="big">{{ sending ? 'Send it now, without where I am' : kind === 'safety' ? 'Send it: call whoever is on duty' : 'Send the report' }}</button>
    </div>
  </form>
</template>

<style scoped>
.first { border: 2px solid var(--ds-danger); }
.more { display: grid; gap: 0.625rem; }
.shot { display: grid; justify-items: start; gap: 0.25rem; }
.shot img { width: 100%; max-height: 16rem; border-radius: 0.75rem; object-fit: cover; }
.is-set { cursor: default; border-color: var(--ds-success); }
.is-set span { flex: 1; }
</style>
