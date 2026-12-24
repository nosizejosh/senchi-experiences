<script setup lang="ts">
/** Naming your business after signing in without one (Google sign-in, or a sign-up that stopped halfway), while self sign-up is open (#68, D291) */
definePageMeta({ auth: { only: 'user' }, layout: false })
useHead({ title: 'Name your business' })

const auth = useAuth()
if (!auth.loggedIn.value) await navigateTo('/signin?redirect=/signup/business')
const { data: signup } = await useFetch<{ tenantSignup: boolean }>('/api/platform/signup')
const name = ref('')
const address = ref('')
const edited = ref(false)
const busy = ref(false)
const problem = ref('')
const toAddress = (v: string) => v.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48)
watch(name, (v) => {
  if (!edited.value) address.value = toAddress(v)
})
const ready = computed(() => name.value.trim().length >= 2 && toAddress(address.value).length >= 2)

async function create() {
  busy.value = true
  problem.value = ''
  const slug = toAddress(address.value)
  const res = await auth.organization.create({ name: name.value.trim(), slug }) as unknown as { error?: { message?: string } | null }
  if (res.error) {
    problem.value = res.error.message ?? 'Could not save it. Try again.'
    busy.value = false
    return
  }
  await auth.fetchSession()
  await navigateTo(`/admin/${slug}/apply`)
}
</script>

<template>
  <UContainer class="flex items-center justify-center sm:p-4 sm:min-w-160">
    <UCard class="w-full max-w-md">
      <template #header>
        <h1 class="p-4 text-center text-xl font-semibold">
          {{ signup?.tenantSignup ? 'Name your business' : 'You\'re not in an organisation' }}
        </h1>
      </template>
      <div v-if="!signup?.tenantSignup" class="space-y-4 text-center">
        <p>Organisations join by invitation from 82Brands. Use the link in your invitation email.</p>
        <UButton to="/logout" label="Sign out" color="neutral" variant="outline" />
      </div>
      <form v-else class="space-y-4" @submit.prevent="create">
        <p class="text-sm text-muted">
          Next, you'll tell us about it. 82Brands reads every application before a business can sell. If a business invited you, use the link in your invitation email instead.
        </p>
        <UFormField label="Business name" name="business-name">
          <UInput v-model="name" maxlength="100" autocomplete="organization" class="w-full" />
        </UFormField>
        <UFormField label="Your address in the back office" name="business-address" :help="`/admin/${toAddress(address) || 'your-business'}`">
          <UInput v-model="address" maxlength="48" autocomplete="off" class="w-full" @input="edited = true" />
        </UFormField>
        <p v-if="problem" class="text-sm text-error" role="alert">
          {{ problem }}
        </p>
        <UButton type="submit" block label="Continue" :disabled="!ready" :loading="busy" />
      </form>
    </UCard>
  </UContainer>
</template>
