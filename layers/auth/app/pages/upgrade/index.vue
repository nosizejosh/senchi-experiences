<template>
  <div class="min-h-screen flex items-center justify-center">
    <div class="text-center space-y-4">
      <UIcon name="i-lucide-info" class="h-12 w-12 text-primary mx-auto" />
      <h1 class="text-2xl font-bold">No subscription required</h1>
      <p class="text-gray-500">Access to Senchi Experiences does not require a paid plan.</p>
      <UButton @click="navigateTo('/')">Go home</UButton>
    </div>
  </div>
</template>

<script setup lang="ts">
definePageMeta({ auth: false })
</script>
