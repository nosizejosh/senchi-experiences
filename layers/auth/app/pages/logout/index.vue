<script setup lang="ts">
definePageMeta({
  layout: false,
  auth: false
})

const auth = useAuth()
const localePath = useLocalePath()
const { loggedIn } = auth

onMounted(async () => {
  if (loggedIn.value) {
    await auth.signOut({ redirectTo: localePath('/signin') })
  } else {
    navigateTo(localePath('/signin'))
  }
})
</script>

<template>
  <div class="flex items-center justify-center min-h-screen">
    <div class="text-center">
      <UIcon name="i-lucide-loader-2" class="size-8 animate-spin text-primary" />
      <p class="mt-4 text-muted">Logging out...</p>
    </div>
  </div>
</template>
