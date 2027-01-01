<script setup lang="ts">
/**
 * What the rules do by themselves (#1089, D449), at the top of System → Rules:
 * the tasks waiting for a person, what a playbook did that still stands and
 * can be undone, and each playbook's switch.
 */
import type { PlaybooksNow } from '../../server/playbooks/run'

const { data, refresh, error } = await useFetch<PlaybooksNow>('/api/admin/playbooks', { key: 'admin-playbooks' })
const switches = ref(false)
const earlier = ref(false)
const on = computed(() => data.value?.playbooks.filter(p => p.on).length ?? 0)
/** One rule can do the same thing for several reasons (R11's three messages): its own name tells them apart */
const several = (p: PlaybooksNow['playbooks'][number]) => (data.value?.playbooks ?? []).filter(x => x.rule === p.rule && x.action === p.action).length > 1
async function changed() {
  await Promise.all([refresh(), refreshNuxtData('rule-flags')])
}
</script>

<template>
  <section class="space-y-3" aria-labelledby="rule-tasks" data-rule-playbooks>
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h2 id="rule-tasks" class="text-base font-semibold text-highlighted">What needs you</h2>
      <UButton :label="`Playbooks: ${on ? `${on} of ${data?.playbooks.length} on` : 'all off'}`" icon="i-lucide-toggle-left" color="neutral" variant="outline" size="sm" @click="switches = true" />
    </div>
    <UAlert v-if="error" color="error" variant="subtle" title="The tasks didn't load" :description="error.statusMessage || 'Try again in a moment.'" />
    <template v-else-if="data">
      <ul v-if="data.waiting.length" class="divide-y divide-default rounded-lg border border-default">
        <RuleTask v-for="r in data.waiting" :key="r.id" :run="r" @changed="changed" />
      </ul>
      <p v-else class="text-sm text-muted">{{ on ? 'No rule is waiting for you.' : 'Nothing runs yet: every playbook is off. Switch one on and a crossed limit writes you a task here.' }}</p>

      <template v-if="data.standing.length">
        <h3 class="text-sm font-semibold text-highlighted">Done, and still in force</h3>
        <ul class="divide-y divide-default rounded-lg border border-default">
          <RuleTask v-for="r in data.standing" :key="r.id" :run="r" @changed="changed" />
        </ul>
      </template>

      <template v-if="data.before.length">
        <UButton :label="earlier ? 'Hide earlier ones' : `Earlier (${data.before.length})`" variant="link" color="neutral" class="px-0" @click="earlier = !earlier" />
        <ul v-if="earlier" class="divide-y divide-default rounded-lg border border-default">
          <RuleTask v-for="r in data.before" :key="r.id" :run="r" @changed="changed" />
        </ul>
      </template>
    </template>

    <USlideover v-model:open="switches" title="Playbooks" description="What the app does when a rule's limit is crossed. Each has its own switch, and runs at its rule's level." :ui="{ content: 'max-w-xl' }">
      <template #body>
        <div class="space-y-6">
          <ul v-if="data" class="space-y-2 text-sm">
            <li v-for="p in data.playbooks" :key="p.id"><b>{{ p.rule }}</b> · {{ several(p) ? p.name : p.action }}. Level {{ p.level }}, {{ data.levels[p.level].label.toLowerCase() }}<template v-if="p.door"> ({{ p.door.toLowerCase() }}: always waits for a yes)</template><template v-else-if="p.firstWaits"> (the first one waits for a yes)</template>.</li>
          </ul>
          <AdminRuleSettings group="playbooks" @saved="refresh()" />
        </div>
      </template>
    </USlideover>
  </section>
</template>
