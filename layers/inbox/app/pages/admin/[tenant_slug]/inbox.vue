<script setup lang="ts">
/**
 * Inbox (#43, #61, D302): guests' WhatsApp chats that need a person. Those
 * waiting come first; opening one shows its words, who it is and their
 * bookings here, and a reply goes back on WhatsApp. Owners and admins of a
 * host (the server refuses everyone else). docs/manual/34-whatsapp.md
 */
interface ChatRow { id: string, waiting: boolean, withPerson: boolean, why: string | null, waitingSince: string | null, lastGuestAt: string }
interface Chat { id: string, phone: string | null, withPerson: boolean, waiting: boolean, why: string | null, messages: Array<{ from: 'guest' | 'concierge' | 'person' | 'site', text: string, at: string }>, lastGuestAt: string, canReply: boolean, bookings: Array<{ code: string, status: string, date: string }> }

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const toast = useToast()
const slug = computed(() => String(route.params.tenant_slug))
const { data, error, refresh, status } = await useFetch<{ on: boolean, chats: ChatRow[] }>(() => `/api/host/${slug.value}/chats`)
const notHost = computed(() => error.value?.statusCode === 404)
const notAllowed = computed(() => error.value?.statusCode === 403)

const chat = ref<Chat | null>(null)
const text = ref('')
const problem = ref('')
const opened = computed(() => typeof route.query.chat === 'string' ? route.query.chat : null)
async function load(id: string) {
  problem.value = ''
  try {
    chat.value = await $fetch<Chat>(`/api/host/${slug.value}/chats/${id}`)
  }
  catch {
    chat.value = null
    problem.value = 'That chat isn\'t here any more. Chats are deleted 30 days after the guest last wrote.'
  }
}
const open = (id: string | null) => router.replace({ query: id ? { chat: id } : {} })
watch(opened, (id) => {
  text.value = ''
  if (id) load(id)
  else chat.value = null
})

/* New words show within 20 seconds; what you are typing stays. Reading is audited, so the open chat is read again only when it has news */
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  if (opened.value) load(opened.value)
  timer = setInterval(async () => {
    if (document.hidden || !data.value?.on) return
    await refresh()
    const row = data.value?.chats.find(c => c.id === opened.value)
    if (row && chat.value && row.lastGuestAt !== chat.value.lastGuestAt) await load(row.id)
  }, 20_000)
})
onBeforeUnmount(() => clearInterval(timer))

const busy = ref(false)
async function act(what: 'reply' | 'done') {
  if (!chat.value || busy.value) return
  busy.value = true
  const id = chat.value.id
  try {
    const r = await $fetch<{ result?: string }>(`/api/host/${slug.value}/chats/${id}/${what}`, { method: 'POST', body: what === 'reply' ? { text: text.value } : {} })
    if (what === 'reply') {
      text.value = ''
      toast.add(r.result === 'held' ? { title: 'Held, not sent', description: 'Messages aren\'t live here, and this number isn\'t on the allowlist.', color: 'warning' } : { title: 'Sent' })
      await load(id)
    }
    else {
      toast.add({ title: 'Done', description: 'If they write again, the concierge answers first.' })
      await open(null)
    }
    await refresh()
  }
  catch (e) {
    toast.add({ title: what === 'reply' ? 'Not sent' : 'Not changed', description: (e as { data?: { statusMessage?: string } })?.data?.statusMessage ?? 'Something went wrong', color: 'error' })
  }
  finally {
    busy.value = false
  }
}

const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
const WHO = { guest: 'Guest', concierge: 'Concierge', person: 'You', site: 'Automatic' } as const
const waiting = computed(() => data.value?.chats.filter(c => c.waiting).length ?? 0)
</script>

<template>
  <UDashboardPanel id="inbox">
    <template #header>
      <UDashboardNavbar :title="t('nav.inbox')">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #trailing>
          <UBadge v-if="waiting" :label="`${waiting} waiting`" color="warning" variant="subtle" />
        </template>
        <template #right>
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <UCard v-if="notHost">
        <p class="text-sm text-muted">Guests' WhatsApp chats show here in a host organisation.</p>
      </UCard>
      <UCard v-else-if="notAllowed">
        <p class="text-sm text-muted">Only the host's owners and admins read and answer guests' chats.</p>
      </UCard>
      <UAlert v-else-if="error" color="error" variant="subtle" title="Could not load the chats" :description="error.statusMessage || error.message" />
      <template v-else-if="data">
        <UAlert v-if="!data.on" color="neutral" variant="subtle" icon="i-lucide-message-circle-off" title="WhatsApp is off" description="Guests' chats will show here once the business number is connected. Until then guests are told by text and email, and Ask a person opens WhatsApp on your own number." />
        <p v-else class="max-w-3xl text-sm text-muted">Guests who wrote on WhatsApp and need a person. You can answer for 24 hours after they last wrote. Chats are deleted after 30 days.</p>

        <div v-if="data.chats.length" class="grid gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
          <ul class="divide-y divide-default self-start rounded-lg border border-default" :class="opened ? 'hidden lg:block' : ''" aria-label="Chats">
            <li v-for="c in data.chats" :key="c.id">
              <button type="button" class="w-full px-4 py-3 text-left hover:bg-elevated" :class="c.id === opened ? 'bg-elevated' : ''" :aria-current="c.id === opened || undefined" @click="open(c.id)">
                <span class="flex items-center justify-between gap-2 text-sm">
                  <span class="font-medium" :class="c.waiting ? 'text-highlighted' : 'text-muted'">{{ c.waiting ? 'Waiting for you' : c.withPerson ? 'Answered' : 'Done' }}</span>
                  <span class="shrink-0 text-xs text-muted">{{ when(c.lastGuestAt) }}</span>
                </span>
                <span class="mt-0.5 block truncate text-sm text-muted">{{ c.why ?? 'With the concierge' }}</span>
              </button>
            </li>
          </ul>

          <section v-if="opened" class="min-w-0 space-y-4" aria-label="Chat">
            <UButton class="lg:hidden" icon="i-lucide-arrow-left" color="neutral" variant="ghost" size="sm" label="All chats" @click="open(null)" />
            <p v-if="problem" class="text-sm text-muted">{{ problem }}</p>
            <template v-if="chat">
              <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <a v-if="chat.phone" :href="`tel:${chat.phone}`" class="font-semibold text-highlighted underline">{{ chat.phone }}</a>
                <span v-else class="font-semibold text-highlighted">Their number is hidden</span>
                <NuxtLink v-for="b in chat.bookings" :key="b.code" :to="`/admin/${slug}/bookings/${b.code}`" class="text-primary underline">{{ b.code }} · {{ b.date }}</NuxtLink>
                <span v-if="chat.why" class="basis-full text-muted">{{ chat.why }}</span>
              </div>
              <ol class="space-y-3">
                <li v-for="(m, i) in chat.messages" :key="i" class="flex" :class="m.from === 'guest' ? '' : 'justify-end'">
                  <div class="max-w-[85%] rounded-lg px-3 py-2 text-sm" :class="m.from === 'guest' ? 'bg-elevated' : 'border border-default'">
                    <p class="text-xs text-muted">{{ WHO[m.from] }} · {{ when(m.at) }}</p>
                    <p class="whitespace-pre-wrap break-words text-default">{{ m.text }}</p>
                  </div>
                </li>
              </ol>
              <form v-if="chat.canReply" class="space-y-2" @submit.prevent="act('reply')">
                <UFormField label="Your reply">
                  <UTextarea v-model="text" class="w-full" :rows="3" maxlength="2000" autoresize />
                </UFormField>
                <div class="flex flex-wrap gap-2">
                  <UButton type="submit" icon="i-lucide-send" label="Send on WhatsApp" :loading="busy" :disabled="!text.trim()" />
                  <UButton v-if="chat.withPerson" color="neutral" variant="outline" label="Done" :disabled="busy" @click="act('done')" />
                </div>
              </form>
              <div v-else class="flex flex-wrap items-center gap-3 text-sm text-muted">
                <p>More than 24 hours have passed since they wrote, so WhatsApp won't take a reply.{{ chat.phone ? ' Call them instead.' : '' }}</p>
                <UButton v-if="chat.withPerson" color="neutral" variant="outline" size="sm" label="Done" :disabled="busy" @click="act('done')" />
              </div>
            </template>
          </section>
          <p v-else class="hidden self-start text-sm text-muted lg:block">Choose a chat to read it.</p>
        </div>
        <p v-else-if="data.on && status !== 'pending'" class="text-sm text-muted">No one is waiting for a person.</p>
      </template>
    </template>
  </UDashboardPanel>
</template>
