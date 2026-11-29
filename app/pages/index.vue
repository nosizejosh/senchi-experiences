<script setup lang="ts">
definePageMeta({
  layout: false
})

const localePath = useLocalePath()
// One app name everywhere (NUXT_PUBLIC_APP_NAME) until the brand is chosen (#21)
const appName = useRuntimeConfig().public.appName || 'Senchi Experiences'
useHead({ title: appName })
</script>

<template>
  <div class="min-h-screen flex flex-col items-center justify-center bg-gray-50 dark:bg-gray-900">
    <h1 class="text-4xl font-bold mb-4">{{ appName }}</h1>
    <p class="text-gray-600 dark:text-gray-400 mb-8">Themed lakeside escapes, day trips and experiences</p>
    <UButton :to="localePath('/signin')" size="lg">
      Sign In
    </UButton>
  </div>
</template>
