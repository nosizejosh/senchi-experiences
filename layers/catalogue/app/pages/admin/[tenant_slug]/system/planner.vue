<script setup lang="ts">
/**
 * System → Planner (#661, D267, D275): how the planner lays out a day,
 * estimates travel, prices airport pick-ups, starts a plan, runs a treasure trail (#128) and offers the app (#980), each defaulting
 * to how it was built. Sys-admins only (the server's System guard refuses
 * everyone else, D27); saving needs two-step sign-in and a reason. Plans and
 * quotes follow a change within a minute; a booking keeps the day it was
 * made with. docs/manual/04-platform-switches.md#the-planner
 */
const status = ref<{ refresh: () => Promise<void> } | null>(null)
</script>

<template>
  <div class="space-y-4 p-4">
    <div class="space-y-1">
      <h1 class="text-xl font-semibold text-highlighted">Planner</h1>
      <p class="max-w-3xl text-sm text-muted">
        The rules the planner shapes a guest's day with. Times are suggestions until each partner confirms theirs; a product's own length, schedule, wait and bags win over these.
      </p>
    </div>
    <AdminRuleSettings group="planner_day" />
    <AdminRuleSettings group="near_you" />
    <div class="space-y-2">
      <AdminRuleSettings group="places" @saved="status?.refresh()" />
      <!-- How sure a gate's pin must be, and how long its links live (#1307) -->
      <AdminRuleSettings group="gates" />
      <AdminPlacesStatus ref="status" />
    </div>
    <AdminRuleSettings group="airport_pickup" />
    <AdminRuleSettings group="planner" />
    <AdminRuleSettings group="trails" />
    <AdminRuleSettings group="keep_on_phone" />
    <AdminRuleSettings group="hunts" />
    <AdminRuleSettings group="hunt-tickets" />
    <AdminRuleSettings group="hunt-sponsors" />
    <AdminRuleSettings group="people-around" />
  </div>
</template>
