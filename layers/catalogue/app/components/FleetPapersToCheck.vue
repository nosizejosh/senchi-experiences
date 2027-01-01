<script setup lang="ts">
/** Papers of an owner's cars that wait for 82Brands (#1118, #1120): read each against the plate, then good until a day, or back with why */
const props = defineProps<{ cars: FleetCarData[] }>()
const emit = defineEmits<{ answered: [] }>()
const toast = useToast()
const waiting = computed(() => props.cars.flatMap(c => c.papers.filter(p => p.state === 'waiting').map(p => ({ car: c, paper: p }))))
const busy = ref('')
/** What is typed beside each answer, by the paper it is about */
const words = ref<Record<string, string>>({})
const days = ref<Record<string, string>>({})
const back = ref('')
async function answerPaper(id: string, body: ({ ok: true, expiresOn: string } | { ok: false, note: string }) & { plate: string }) {
  busy.value = id
  try {
    await $fetch(`/api/admin/vehicles/papers/${id}`, { method: 'POST', body })
    toast.add({ title: body.ok ? 'Paper checked' : 'Sent back to its owner', color: 'success' })
    back.value = ''
    emit('answered')
  }
  catch (e) { toast.add({ title: 'Not saved', description: asApiError(e)?.data?.statusMessage ?? 'Try again.', color: 'error' }) }
  finally { busy.value = '' }
}
</script>

<template>
  <section v-if="waiting.length" class="flex flex-col gap-3">
    <h3 class="font-medium text-highlighted">
      Papers to check ({{ waiting.length }})
    </h3>
    <div v-for="{ car, paper } in waiting" :key="paper.id" class="flex flex-col gap-3 rounded-lg border border-default p-4 text-sm">
      <p><b class="text-highlighted">{{ car.plate }}</b>, {{ fleetCarName(car) }}: {{ CAR_PAPERS[paper.kind].label }}</p>
      <UButton :to="`/api/admin/vehicles/papers/${paper.id}/file`" external target="_blank" icon="i-lucide-file-text" label="Open it" color="neutral" variant="outline" class="self-start" :aria-label="`Open it: ${CAR_PAPERS[paper.kind].label}, ${car.plate}`" />
      <form v-if="back === paper.id" class="flex flex-col gap-3" @submit.prevent="answerPaper(paper.id, { ok: false, note: words[paper.id] ?? '', plate: car.plate })">
        <UFormField label="What is wrong with it?" help="Its owner reads this.">
          <UInput v-model="words[paper.id]" :maxlength="300" class="w-full max-w-xl" />
        </UFormField>
        <div class="flex gap-2">
          <UButton type="submit" label="Send it back" :disabled="!(words[paper.id] ?? '').trim()" :loading="busy === paper.id" />
          <UButton label="Not yet" color="neutral" variant="ghost" @click="back = ''" />
        </div>
      </form>
      <form v-else class="flex flex-wrap items-end gap-3" @submit.prevent="answerPaper(paper.id, { ok: true, expiresOn: days[paper.id] ?? paper.expiresOn, plate: car.plate })">
        <UFormField label="Its last day, as you read it">
          <UInput :model-value="days[paper.id] ?? paper.expiresOn" type="date" @update:model-value="v => { days[paper.id] = String(v) }" />
        </UFormField>
        <UButton type="submit" label="It's good" :loading="busy === paper.id" />
        <UButton label="Send it back" color="neutral" variant="outline" @click="back = paper.id" />
      </form>
    </div>
  </section>
</template>
