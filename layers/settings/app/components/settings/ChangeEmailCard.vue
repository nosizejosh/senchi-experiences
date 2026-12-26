<script setup lang="ts">
/**
 * Settings → Profile: change the email you sign in with (#711, D381). It asks
 * for the password; the link goes to the new address, and nothing changes
 * until it is opened in a browser where you're signed in.
 */
import type { FormSubmitEvent } from '@nuxt/ui'

const auth = useAuth()
const toast = useToast()
const route = useRoute()
const router = useRouter()

const schema = z.object({
  newEmail: z.email('Type the whole address'),
  password: z.string().min(1, 'Type your password')
})
type Schema = z.output<typeof schema>
const state = reactive<Partial<Schema>>({ newEmail: undefined, password: undefined })
const loading = ref(false)
/** Where the link went, until the page is left */
const sentTo = ref('')

const fail = (title: string, description: string) => toast.add({ title, description, icon: 'i-lucide-alert-circle', color: 'error' })

async function onSubmit(event: FormSubmitEvent<Schema>) {
  const newEmail = event.data.newEmail.trim().toLowerCase()
  if (newEmail === auth.user.value?.email?.toLowerCase()) return fail('Nothing to change', 'You sign in with that address already.')
  loading.value = true
  // The password goes to our own check in server/utils/changeEmail.ts; Better-Auth's types don't know it
  const { error } = await auth.client.changeEmail({ newEmail, password: event.data.password, callbackURL: `${route.path}?email=changed` } as Parameters<typeof auth.client.changeEmail>[0])
  loading.value = false
  if (error) return fail('Not sent', error.status === 429 ? 'That\'s a few tries now. Wait an hour, then try again.' : error.message || 'Please try again.')
  sentTo.value = newEmail
  Object.assign(state, { newEmail: '', password: '' })
}

// Back from the link: changed, or why not. Then the address is tidied, so a reload doesn't say it twice
const WHY: Record<string, [string, string]> = {
  'in-use': ['Not changed', 'Somebody has started using that address here. Choose another.'],
  'TOKEN_EXPIRED': ['That link has run out', 'It works for an hour. Ask for a new one below.'],
  'INVALID_USER': ['Not changed', 'That link is for another account. Sign in to it, then open the link again.']
}
onMounted(async () => {
  const said = route.query.email
  if (typeof said !== 'string') return
  const why = typeof route.query.error === 'string' ? route.query.error : said
  await router.replace({ path: route.path })
  if (why === 'sign-in-first') {
    toast.add({ title: 'One more step', description: 'You\'re signed in now. Open the link in the email again to change your address.', icon: 'i-lucide-mail', color: 'info' })
    return
  }
  if (why !== 'changed') return fail(...(WHY[why] ?? ['That link doesn\'t work any more', 'It may have been used already. Your sign-in email is the one shown below.']))
  await auth.fetchSession()
  toast.add({ title: 'Email changed', description: `You sign in with ${auth.user.value?.email} from now on.`, icon: 'i-lucide-check', color: 'success' })
})
</script>

<template>
  <UPageCard
    title="Change your email"
    description="We send a link to the new address. Nothing changes until you open it here, in a browser where you're signed in."
    variant="subtle"
  >
    <UAlert
      v-if="sentTo"
      color="neutral"
      variant="subtle"
      icon="i-lucide-mail"
      title="Look in that inbox"
      :description="`If ${sentTo} isn't used by another account here, a link is on its way to it. It works for an hour. Until then you sign in as before.`"
    />
    <UForm :schema="schema" :state="state" class="flex flex-col gap-4 max-w-xs" @submit="onSubmit">
      <UFormField name="newEmail" label="New email">
        <UInput v-model="state.newEmail" type="email" autocomplete="email" class="w-full" />
      </UFormField>
      <UFormField name="password" label="Your password">
        <UInput v-model="state.password" type="password" autocomplete="current-password" class="w-full" />
      </UFormField>
      <UButton label="Send the link" class="w-fit" type="submit" :loading="loading" />
    </UForm>
  </UPageCard>
</template>
