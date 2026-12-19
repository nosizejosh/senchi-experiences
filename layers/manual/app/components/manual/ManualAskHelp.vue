<script setup lang="ts">
/**
 * Ask Help (#666, D269): "Ask how to do something" at the top of Help. Shown
 * only when the server says this reader may ask (switch, key, role offered,
 * room under the cap). The answer is the manual's steps, written by the model
 * from sections this reader may read, with a link to each section it used;
 * it is shown as text, never as HTML. When the manual doesn't cover the
 * question, it says so and offers search and Feedback.
 */
interface Source { n: number, slug: string, anchor: string | null, page: string, heading: string }
interface Reply { ended?: 'off' | 'cap' | 'limit' | 'error', message?: string, covered?: boolean, text?: string, sources?: Source[] }

const props = defineProps<{ base: string }>()
const emit = defineEmits<{ search: [] }>()
const route = useRoute()
const config = useRuntimeConfig()

const on = ref(false)
const provider = ref('')
onMounted(async () => {
  // Asked after the page is up, so Help draws as fast as before for everyone
  const r = await $fetch<{ on: boolean, provider?: string }>('/api/manual/ask').catch(() => ({ on: false, provider: '' }))
  on.value = r.on
  provider.value = r.provider ?? ''
})

const question = ref('')
const asking = ref(false)
const reply = ref<Reply | null>(null)
const asked = ref('')

async function ask() {
  const q = question.value.trim()
  if (q.length < 3 || asking.value) return
  asking.value = true
  asked.value = q
  reply.value = null
  try {
    reply.value = await $fetch<Reply>('/api/manual/ask', { method: 'POST', body: { question: q } })
    if (reply.value.ended === 'off') on.value = false
  }
  catch (e) {
    const status = (e as { statusCode?: number }).statusCode
    reply.value = { ended: 'error', message: status === 429 ? 'Too many questions. Wait a minute.' : 'Ask Help couldn\'t answer just now. Try again in a minute, or search the manual.' }
  }
  finally {
    asking.value = false
  }
}

const sourceTo = (s: Source) => `${props.base}/${s.slug}${s.anchor ? `#${s.anchor}` : ''}`
const sourceLabel = (s: Source) => (s.heading && s.heading !== s.page ? `${s.page} › ${s.heading}` : s.page)

/** The answer's text in pieces: words, and each [n] as a link to its section */
const pieces = computed(() => {
  const r = reply.value
  if (!r?.covered || !r.text) return []
  const by = new Map((r.sources ?? []).map(s => [s.n, s]))
  return r.text.split(/(\[\d{1,2}\])/).filter(Boolean).map((p) => {
    const m = p.match(/^\[(\d{1,2})\]$/)
    const s = m ? by.get(Number(m[1])) : undefined
    return s ? { source: s } : { text: p }
  })
})

async function feedback() {
  const tester = await $fetch('/api/lab/me').then(() => true, () => false)
  const href = feedbackHref({ tester, contactEmail: config.public.appContactEmail as string, path: route.path, helpPath: props.base })
  if (href.startsWith('mailto:')) window.location.href = href
  else await navigateTo(href)
}
</script>

<template>
  <section v-if="on" class="mb-8 rounded-lg border border-default p-4" aria-labelledby="ask-help-title">
    <h2 id="ask-help-title" class="text-base font-semibold text-highlighted">
      Ask how to do something
    </h2>
    <p class="mt-1 text-sm text-muted">
      I answer from this manual only, with a link to each part I used. Your question goes to {{ provider || 'an AI service' }} with those parts of the manual, and nothing else about you or your bookings; it's kept here 30 days so we can see what the manual is missing.
    </p>
    <form class="mt-3 flex flex-col gap-2 sm:flex-row" @submit.prevent="ask">
      <UInput
        v-model="question"
        class="flex-1"
        placeholder="How do I …"
        :maxlength="300"
        aria-label="Your question"
        :disabled="asking"
      />
      <UButton type="submit" label="Ask" icon="i-lucide-sparkles" :loading="asking" :disabled="question.trim().length < 3" />
    </form>

    <div v-if="reply" class="mt-4 text-sm" aria-live="polite">
      <p class="text-muted">
        You asked: {{ asked }}
      </p>
      <template v-if="reply.covered">
        <p class="mt-2 whitespace-pre-line leading-relaxed text-default">
          <template v-for="(p, i) in pieces" :key="i">
            <NuxtLink v-if="p.source" :to="sourceTo(p.source)" class="text-primary underline underline-offset-2" :aria-label="`From ${sourceLabel(p.source)}`">[{{ p.source.n }}]</NuxtLink>
            <template v-else>
              {{ p.text }}
            </template>
          </template>
        </p>
        <p class="mt-3 font-medium text-highlighted">
          From the manual
        </p>
        <ul class="mt-1 space-y-1">
          <li v-for="s in reply.sources" :key="s.n">
            <NuxtLink :to="sourceTo(s)" class="text-primary underline underline-offset-2">[{{ s.n }}] {{ sourceLabel(s) }}</NuxtLink>
          </li>
        </ul>
        <p class="mt-3 text-xs text-muted">
          Written by AI from the parts above. If a step doesn't match what you see, follow the manual and use Feedback.
        </p>
      </template>
      <template v-else-if="reply.covered === false">
        <p class="mt-2 text-default">
          {{ reply.text }}
        </p>
        <div class="mt-2 flex flex-wrap gap-2">
          <UButton label="Search the manual" icon="i-lucide-search" color="neutral" variant="outline" size="sm" @click="emit('search')" />
          <UButton label="Feedback: tell us what's missing" icon="i-lucide-message-square" color="neutral" variant="ghost" size="sm" @click="feedback" />
        </div>
      </template>
      <p v-else class="mt-2 text-default">
        {{ reply.message }}
      </p>
    </div>
  </section>
</template>
