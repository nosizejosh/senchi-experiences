<script setup lang="ts">
/**
 * Settings → Booking rules (#658, D267, D271): a host's own values for the
 * business rules a host chooses, beside the platform's, which it follows
 * until its owner saves its own. Its members read them; the owner (or a
 * sys-admin) changes them with two-step sign-in and a reason. The server
 * refuses a partner-only organisation (404).
 * docs/manual/17-bookings.md#booking-rules
 */
const route = useRoute()
const slug = computed(() => String(route.params.tenant_slug))
const { profile } = useOrgProfile()
</script>

<template>
  <div class="space-y-4">
    <p class="text-sm text-muted">
      Rules each host chooses for its own bookings. Until you save your own, you follow the platform's (82Brands' System). A booking or ask keeps the rules it was made under.
    </p>
    <template v-if="profile?.isHost">
      <AdminRuleSettings group="host-bookings" :host="slug" />
      <AdminRuleSettings group="partner-answers" :host="slug" />
      <AdminRuleSettings group="partner-schedule" :host="slug" />
      <AdminRuleSettings group="in-stay" :host="slug" />
      <AdminRuleSettings group="channels" :host="slug" />
      <AdminRuleSettings group="people-around-stays" :host="slug" />
      <ReviewReplyLink :host="slug" />
    </template>
    <p v-else-if="profile" class="text-sm text-muted">Only hosts have booking rules.</p>
  </div>
</template>
