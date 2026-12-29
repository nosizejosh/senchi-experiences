<script setup lang="ts">
/**
 * System → Activity (#1035, #1036; D425, D426): everything that happened, and
 * the log itself (whether it is as it was written, how long it is kept, when
 * a jump is told). Sys-admins only (the server's System guard refuses
 * everyone else, D27). docs/manual/44-system-activity.md
 */
const route = useRoute()
const VIEWS = [{ value: 'lines', label: 'What happened' }, { value: 'log', label: 'The log itself' }]
const view = computed(() => route.query.view === 'log' ? 'log' : 'lines')
</script>

<template>
  <div class="space-y-4 p-4">
    <div class="space-y-1">
      <h1 class="text-xl font-semibold text-highlighted">Activity</h1>
      <p class="max-w-3xl text-sm text-muted">Everything that happens on the site leaves one line: what it was, who did it and when, in Accra time. No line holds a guest's name or number; a reason someone typed beside one can, so the file leaves out those on bookings.</p>
    </div>
    <nav class="flex gap-2" aria-label="Activity">
      <UButton v-for="v in VIEWS" :key="v.value" :label="v.label" :to="{ query: v.value === 'log' ? { view: 'log' } : {} }" :active="view === v.value" active-variant="subtle" variant="ghost" color="neutral" class="min-h-11 sm:min-h-0" :aria-current="view === v.value ? 'page' : undefined" />
    </nav>
    <PlatformActivity v-if="view === 'lines'" />
    <template v-else>
      <ActivityLogCard />
      <AdminRuleSettings group="activity" />
      <AdminRuleSettings group="activity-alerts" />
      <AgentCallsCard />
    </template>
  </div>
</template>
