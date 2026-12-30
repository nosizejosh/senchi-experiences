<script setup lang="ts">
/** The test in person (#1106, D456): the day and who goes, then the checklist, filled in standing there. What must pass and doesn't sends the pack back */
import { VERIFY_LIMITS, type TestAnswer, type TestKey } from '../../shared/utils/verify'
import type { VerifyPage } from '../../server/utils/verify'

const props = defineProps<{ page: VerifyPage }>()
const { send, busy } = useVerifySend()
const today = new Date().toISOString().slice(0, 10)
const people = computed(() => props.page.team.map(t => ({ value: t.id, label: t.name })))
const known = (id: string | null) => id && props.page.team.some(t => t.id === id) ? id : undefined

const plan = reactive({ day: props.page.testDay ?? '', tester: known(props.page.testerId) })
const book = () => send('book', 'test', { method: 'PUT', body: { ...plan } }, 'The test is booked')

const done = reactive({ on: props.page.testDay && props.page.testDay <= today ? props.page.testDay : today, tester: known(props.page.testerId), note: '', back: '' })
// Booked for someone after the page opened: that person
watch(() => props.page.testerId, (t) => { done.tester ??= known(t) })
const answers = reactive<Partial<Record<TestKey, TestAnswer>>>({})
const parts = computed(() => [...Map.groupBy(props.page.asked, i => i.part)].map(([part, items]) => ({ part, items })))
const left = computed(() => props.page.asked.filter(i => !answers[i.key]).length)
const failed = computed(() => props.page.asked.filter(i => i.must && answers[i.key] === 'no'))
const choices = (na: boolean) => ([['yes', 'Yes'], ['no', 'No'], ...(na ? [['na', 'Doesn\'t apply']] : [])] as Array<[TestAnswer, string]>)
const save = () => send('test', 'test', { method: 'POST', body: { ...done, answers: { ...answers } } }, failed.value.length ? 'Sent back to the scout' : 'It passed')
</script>

<template>
  <div class="space-y-4">
    <UCard>
      <template #header><h2 class="font-semibold text-highlighted">Book the test</h2><p class="text-sm text-muted">Agree the day with them by phone. Go like a guest would, and pay the price in the pack.</p></template>
      <form class="grid gap-4 sm:grid-cols-[12rem_minmax(0,1fr)_auto] sm:items-end" @submit.prevent="book">
        <UFormField label="Day"><UInput v-model="plan.day" type="date" :min="today" class="w-full" /></UFormField>
        <UFormField label="Who goes"><USelect v-model="plan.tester" :items="people" placeholder="Choose" class="w-full" /></UFormField>
        <UButton type="submit" :label="page.testDay ? 'Change it' : 'Book it'" color="neutral" variant="outline" class="justify-center" :disabled="!plan.day || !plan.tester" :loading="busy === 'book'" />
      </form>
      <AtlasContact v-if="page.hasContact" class="mt-4" :url="`/api/admin/scouts/prospects/${page.prospectId}/contact`" :name="page.name" />
    </UCard>

    <UCard>
      <template #header><h2 class="font-semibold text-highlighted">How it went</h2><p class="text-sm text-muted">Fill it in there. A no to a line marked “must” sends the pack back to the scout.</p></template>
      <form id="test-form" class="space-y-6" @submit.prevent="save">
        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField label="Tried on"><UInput v-model="done.on" type="date" :max="today" class="w-full" /></UFormField>
          <UFormField label="Who tried it"><USelect v-model="done.tester" :items="people" placeholder="Choose" class="w-full" /></UFormField>
        </div>
        <section v-for="p in parts" :key="p.part" class="space-y-1">
          <h3 class="text-sm font-semibold text-highlighted">{{ p.part }}</h3>
          <ul class="divide-y divide-default">
            <li v-for="i in p.items" :key="i.key" class="py-3">
              <fieldset class="flex flex-wrap items-center gap-2">
                <legend class="sr-only">{{ i.ask }}</legend>
                <span class="min-w-0 grow basis-64" aria-hidden="true">{{ i.ask }} <span v-if="i.must" class="whitespace-nowrap text-sm text-muted">must</span></span>
                <UButton v-for="[value, label] in choices(i.na)" :key="value" :label="label" size="lg" :color="answers[i.key] !== value ? 'neutral' : value === 'no' ? 'error' : 'primary'" :variant="answers[i.key] === value ? 'solid' : 'outline'" :aria-pressed="answers[i.key] === value" class="min-w-16 justify-center" @click="answers[i.key] = value" />
              </fieldset>
            </li>
          </ul>
        </section>
        <UFormField label="Anything else to remember" help="For us. The scout doesn't read this."><UTextarea v-model="done.note" :rows="2" autoresize :maxlength="VERIFY_LIMITS.note" class="w-full" /></UFormField>
        <UFormField v-if="failed.length" label="What the scout should put right" help="The scout reads this."><UTextarea v-model="done.back" :rows="3" autoresize :maxlength="VERIFY_LIMITS.note" class="w-full" /></UFormField>
      </form>
      <template #footer>
        <div class="flex flex-wrap items-center gap-3">
          <UButton type="submit" form="test-form" :label="failed.length ? 'Send it back' : 'It passed'" :disabled="!!left || !done.tester || !done.on || (failed.length > 0 && !done.back.trim()) || (!failed.length && page.saidNo)" :loading="busy === 'test'" />
          <p v-if="left" class="text-sm text-muted">{{ left }} {{ left === 1 ? 'line' : 'lines' }} left to answer.</p>
        </div>
      </template>
    </UCard>
  </div>
</template>
