<script setup lang="ts">
/** Going out (#1108, D496): where, until when and a number to ring. Where the phone is goes with it, once, and a phone that can't say still checks in */
import { backByFrom, CHECK_IN_LIMITS, checkCheckIn, offeredBack, type CheckInInput } from '../../shared/utils/checkIns'
import type { FieldHome } from '../../shared/utils/fieldReports'

const props = defineProps<{ field: FieldHome }>()
const emit = defineEmits<{ save: [checkIn: CheckInInput], close: [] }>()
const going = ref('')
const phone = ref(props.field.phone ?? '')
const back = ref(offeredBack(props.field.backBy, new Date()))
const problem = ref('')
const finding = ref(false)
const id = crypto.randomUUID()
const tomorrow = computed(() => {
  const at = backByFrom(back.value, new Date())
  return !!at && at.toISOString().slice(0, 10) !== new Date().toISOString().slice(0, 10)
})
// A second tap goes without where they are: checking in never hangs on the phone knowing
let skip = () => {}
async function save() {
  if (finding.value) return skip()
  const now = new Date()
  const c = { id, going: going.value, phone: phone.value, at: now.toISOString(), backBy: backByFrom(back.value, now)?.toISOString() ?? '', where: null }
  const checked = checkCheckIn(c)
  if ('problem' in checked) { problem.value = checked.problem; return }
  finding.value = true
  const where = await Promise.race([whereAmI(), new Promise<null>((go) => { skip = () => go(null) })])
  finding.value = false
  emit('save', { ...c, ...checked.fields, where })
}
</script>

<template>
  <form class="page" novalidate @submit.prevent="save" @input="problem = ''">
    <header class="bar">
      <button type="button" class="icon" aria-label="Back" @click="emit('close')"><ScoutIcon name="back" /></button>
      <h1 tabindex="-1">Check in</h1>
    </header>
    <p>Someone looks for you if you don't check out.</p>
    <div>
      <label class="field"><span>Where are you going?</span><input v-model="going" type="text" autocomplete="off" :maxlength="CHECK_IN_LIMITS.going" placeholder="Atimpoku, then the craft market"></label>
      <label class="field"><span>Back by</span><input v-model="back" type="time" required><span v-if="tomorrow" class="sub">That is tomorrow.</span></label>
      <label class="field"><span>A number we can ring you on</span><input v-model="phone" type="tel" autocomplete="tel" placeholder="024 123 4567"></label>
    </div>
    <p class="sub">Where you are now is sent with it, once: we don't follow you. Once you have checked out, it is deleted after {{ field.locationDays }} {{ field.locationDays === 1 ? 'day' : 'days' }}, with where you are going and this number.</p>
    <div class="dock">
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      <p v-if="finding" class="sub" role="status">Finding where you are. You aren't checked in yet.</p>
      <button type="submit" class="big">{{ finding ? 'Check in now, without it' : 'Check in' }}</button>
    </div>
  </form>
</template>
