<script setup lang="ts">
/**
 * System → Reminders (#660, D267, D274): when reminders go to guests and
 * payers, when hosts and sys-admins are told about partners' checks and
 * occasions missing a bundle item, and what the trip on the day counts as
 * late, near and over. Each defaults to the value it was built with.
 * Sys-admins only (the server's System guard refuses everyone else, D27);
 * saving needs two-step sign-in and a reason, and applies from the next run.
 * docs/manual/04-platform-switches.md#reminders-and-alerts
 */
</script>

<template>
  <div class="space-y-4 p-4">
    <div class="space-y-1">
      <h1 class="text-xl font-semibold text-highlighted">Reminders</h1>
      <p class="max-w-3xl text-sm text-muted">
        When reminders and alerts go out, and what a guest's trip on the day counts as late, near and over. What a message says and who gets it stay as they are; these set only the timings.
      </p>
    </div>
    <AdminRuleSettings group="reminders" />
    <AdminRuleSettings group="live_day" />
    <!-- WhatsApp's switch, templates and its own messages' timings (#43, D299, D300) -->
    <AdminWhatsAppCard />
    <AdminRuleSettings group="whatsapp_messages" />
    <!-- When come-back messages go (#1099, D510); each one's switch is a playbook in System → Rules -->
    <AdminRuleSettings group="come_backs" />
  </div>
</template>
