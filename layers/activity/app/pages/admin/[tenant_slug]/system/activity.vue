<script setup lang="ts">
/**
 * System → Activity (#1035, D425): whether the event log is as it was
 * written, and how long it is kept. Sys-admins only (the server's System
 * guard refuses everyone else, D27). docs/manual/44-system-activity.md
 */
</script>

<template>
  <div class="space-y-4 p-4">
    <div class="space-y-1">
      <h1 class="text-xl font-semibold text-highlighted">Activity</h1>
      <p class="max-w-3xl text-sm text-muted">Everything that happens on the site leaves one line: what it was, who did it and when, never a guest's name or number.</p>
    </div>
    <ActivityLogCard />
    <AdminRuleSettings group="activity" />
  </div>
</template>
