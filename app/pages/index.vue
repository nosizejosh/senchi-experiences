<script setup lang="ts">
definePageMeta({
  layout: false
})

const { t } = useI18n()
const localePath = useLocalePath()
</script>

<template>
  <div class="min-h-screen flex flex-col items-center justify-center bg-gray-50 dark:bg-gray-900">
    <h1 class="text-4xl font-bold mb-4">{{ t('global.appName') }}</h1>
    <p class="text-gray-600 dark:text-gray-400 mb-8">NuxSaaS Layers Starter</p>
    <UButton :to="localePath('/signin')" size="lg">
      Sign In
    </UButton>
  </div>
</template>
