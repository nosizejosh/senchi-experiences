<script setup lang="ts">
/** A pick-up's driver: the same three boxes for whoever is on duty and for the partner (#1112) */
const d = defineModel<{ name: string, phone: string, car: string }>({ required: true })
</script>

<template>
  <div class="space-y-3">
    <UFormField label="Driver's name" required><UInput v-model="d.name" class="w-full" autocomplete="off" maxlength="80" required /></UFormField>
    <UFormField label="Driver's phone" required><UInput v-model="d.phone" class="w-full" type="tel" autocomplete="off" placeholder="024 123 4567" required /></UFormField>
    <UFormField label="The car" help="Its make, colour and number plate, so the guest finds it." required><UInput v-model="d.car" class="w-full" autocomplete="off" maxlength="80" placeholder="White Toyota Hiace, GR 1234-24" required /></UFormField>
  </div>
</template>
