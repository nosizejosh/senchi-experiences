<script setup lang="ts">
/**
 * A company's booking link, /c/<token> (#585, D256). Checks the link with the
 * server, keeps it on this phone (localStorage, like a group's token) and
 * sends the person on to plan: from then on the planner sends it with every
 * quote and booking, and the server prices the company's stops at its rate
 * card and names the booking for it. Shows only the company's name. Not
 * indexed; no cookies.
 */
import { COMPANY_LINK_KEY, COMPANY_TOKEN, forgetCompanyLink } from '../../../shared/utils/companyLink'

definePageMeta({ layout: 'guest', auth: false })

const route = useRoute()
const token = String(route.params.token ?? '')
const { data, error } = COMPANY_TOKEN.test(token)
  ? await useFetch<{ company: string, expiresOn: string }>(`/api/company-links/${token}`, { key: `company-link-${token}` })
  : { data: ref(null), error: ref(true) }
const ok = computed(() => !error.value && !!data.value)
// Only the server saying the link has ended forgets it: a busy minute (429) or no signal doesn't
const ended = computed(() => !COMPANY_TOKEN.test(token) || (error.value as { statusCode?: number } | true | null) === true || (error.value as { statusCode?: number } | null)?.statusCode === 404)
const kept = ref(false)
const longDay = (iso: string) => formatDate(new Date(`${iso}T00:00:00Z`), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

onMounted(() => {
  try {
    if (ok.value && data.value) {
      window.localStorage.setItem(COMPANY_LINK_KEY, JSON.stringify({ token, name: data.value.company, expiresOn: data.value.expiresOn }))
      kept.value = true
    }
    else if (ended.value) forgetCompanyLink()
  }
  catch { /* private mode: the link still works from this page's button */ }
})
function stop() {
  forgetCompanyLink()
  kept.value = false
}

useSeoMeta({ title: ok.value ? `Booking for ${data.value!.company}` : 'This link has ended', robots: 'noindex, nofollow' })
useHead({ meta: [{ name: 'referrer', content: 'no-referrer' }] })
</script>

<template>
  <div class="mx-auto max-w-xl px-4 pb-16 pt-6 font-sans">
    <section v-if="ok && data" class="card-hero" aria-labelledby="co">
      <p class="text-[0.8125rem] font-bold">Your company's booking link</p>
      <h1 id="co" class="mt-2 font-heading text-[1.875rem] font-extrabold leading-[1.1] tracking-[-0.02em]">Booking for {{ data.company }}</h1>
      <p class="mt-1 text-lg font-bold">At its agreed prices</p>
      <p class="mt-3 text-base">Plan your team's day or stay here. Stops your company agreed prices for show those prices in the total, and your booking is in {{ data.company }}'s name. You pay as usual.</p>
      <p class="mt-2 text-[0.8125rem]">This link works until {{ longDay(data.expiresOn) }}.</p>
      <NuxtLink to="/" class="btn is-main mt-4 w-full">Start planning</NuxtLink>
      <button v-if="kept" type="button" class="btn is-quiet mt-3 w-full" @click="stop">Not booking for {{ data.company }}? Stop using this link</button>
    </section>
    <section v-else-if="!ended" class="card-hero" aria-labelledby="busy">
      <h1 id="busy" class="font-heading text-[1.875rem] font-extrabold leading-[1.1]">I couldn't check this link just now</h1>
      <p class="mt-3 text-base">Check your signal and try again in a minute.</p>
      <a :href="`/c/${token}`" class="btn is-main mt-4 w-full">Try again</a>
    </section>
    <section v-else class="card-hero" aria-labelledby="gone">
      <h1 id="gone" class="font-heading text-[1.875rem] font-extrabold leading-[1.1]">This link has ended</h1>
      <p class="mt-3 text-base">Ask your company for its new booking link, or plan your day at the usual prices.</p>
      <NuxtLink to="/" class="btn is-quiet mt-4 w-full">Plan a day</NuxtLink>
    </section>
  </div>
</template>

<style scoped>
.card-hero { padding: 1.375rem 1.25rem; border-radius: 26px; background: var(--ds-surface-tint); color: var(--ds-ink); }
.btn { display: flex; align-items: center; justify-content: center; min-height: 3.25rem; padding: 0 1rem; border-radius: 999px; font-size: 1rem; font-weight: 800; text-align: center; }
.btn.is-main { background: var(--ds-primary); color: var(--ds-on-primary, #fff); }
.btn.is-quiet { border: 1px solid var(--ds-line-strong); background: var(--ds-surface-raised); color: var(--ds-ink); font-size: 0.875rem; }
</style>
