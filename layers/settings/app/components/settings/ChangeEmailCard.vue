<script setup lang="ts">
/**
 * Settings → Profile: change the email you sign in with (#711, D381). It asks
 * for the password; the link goes to the new address and opens this page
 * (after a sign-in, if need be), which names the address. Nothing changes
 * until the button here is pressed: a link alone never does it.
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
  const { error } = await auth.client.changeEmail({ newEmail, password: event.data.password, callbackURL: route.path } as Parameters<typeof auth.client.changeEmail>[0])
  loading.value = false
  if (error) return fail('Not sent', error.status === 429 ? 'That\'s a few tries now. Wait an hour, then try again.' : error.message || 'Please try again.')
  sentTo.value = newEmail
  Object.assign(state, { newEmail: '', password: '' })
}

// The link opens this page with its token. What it says is shown, not trusted: the server checks it when the button is pressed
const token = computed(() => typeof route.query['change-email'] === 'string' ? route.query['change-email'] : '')
const linkFor = computed(() => {
  try {
    const part = (token.value.split('.')[1] ?? '').replace(/-/g, '+').replace(/_/g, '/')
    const to = (JSON.parse(atob(part)) as { updateTo?: unknown }).updateTo
    // Only an address: a link made up by hand could put any words here
    return z.email().max(254).safeParse(to).data ?? ''
  }
  catch { return '' }
})
const confirming = ref(false)
// The card is below the fold on a phone, and the link was opened for this
const question = useTemplateRef<HTMLElement>('question')
onMounted(() => question.value?.scrollIntoView({ block: 'center' }))
const leaveLink = () => router.replace({ path: route.path })
const WHY: Record<string, string> = {
  TOKEN_EXPIRED: 'That link has run out: it works for an hour. Ask for a new one.',
  INVALID_USER: 'That link is for another account. Sign in to it, then open the link again.',
  INVALID_TOKEN: 'That link doesn\'t work any more. It may have been used already: your sign-in email is the one shown above.'
}
async function confirm() {
  confirming.value = true
  try {
    await $fetch('/api/auth/verify-email', { query: { token: token.value }, headers: { 'x-confirm-email': 'yes' } })
    await auth.fetchSession()
    await leaveLink()
    toast.add({ title: 'Email changed', description: `You sign in with ${auth.user.value?.email} from now on.`, icon: 'i-lucide-check', color: 'success' })
  }
  catch (e) {
    await leaveLink()
    const data = (e as { data?: { code?: string, message?: string } }).data
    fail('Not changed', WHY[data?.code ?? ''] ?? data?.message ?? 'Please try again.')
  }
  confirming.value = false
  sentTo.value = ''
}
</script>

<template>
  <UPageCard
    title="Change your email"
    description="We send a link to the new address. It opens this page, and nothing changes until you say so here."
    variant="subtle"
  >
    <div v-if="linkFor" ref="question" class="flex flex-col gap-3 rounded-md border border-default bg-elevated p-4">
      <p class="text-sm text-highlighted">Sign in with <b class="break-all">{{ linkFor }}</b> from now on, instead of <span class="break-all">{{ auth.user.value?.email }}</span>?</p>
      <p class="text-sm text-muted">Only if you asked for this and the address is yours: whoever reads its mail can get into your account.</p>
      <div class="flex flex-wrap gap-2">
        <UButton label="Use this email" :loading="confirming" @click="confirm" />
        <UButton label="Not now" color="neutral" variant="outline" @click="leaveLink" />
      </div>
    </div>
    <UAlert
      v-if="sentTo && !linkFor"
      color="neutral"
      variant="subtle"
      icon="i-lucide-mail"
      title="Look in that inbox"
      :description="`If ${sentTo} isn't used by another account here, a link is on its way to it. It works for an hour. If none comes in a few minutes, look in spam, then ask again. Until then you sign in as before.`"
    />
    <UForm v-if="!linkFor" :schema="schema" :state="state" class="flex flex-col gap-4 max-w-xs" @submit="onSubmit">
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
