<script setup lang="ts">
/**
 * Guest home (#26, PRD journey step 2): one question, then a tile per theme.
 * Public, server-rendered, in the site's default look. Staff use /admin.
 */
definePageMeta({ layout: 'guest', auth: false })

interface ThemeTile {
  slug: string
  name: string
  status: 'bookable' | 'interest'
  tokens: ThemeTokens
  tagline: string | null
}

const config = useRuntimeConfig().public
const appName = config.appName || 'Senchi Experiences'
const { data: themes } = await useFetch<ThemeTile[]>('/api/themes', { default: () => [] })
const bookable = computed(() => themes.value.filter(t => t.status === 'bookable'))
const comingSoon = computed(() => themes.value.filter(t => t.status === 'interest'))

useThemeSkin(null)
useSeoMeta({
  title: `${appName}: trips to Senchi and the Volta from Accra`,
  description: 'Day trips, weekends and stays at Senchi on the Volta, two hours from Accra. Pick your occasion; we arrange the driver, the cruise, the food and the stay, and you pay by mobile money or card.',
  ogTitle: `${appName}: trips to Senchi and the Volta`,
  ogType: 'website'
})
// Who we are, for search and AI assistants (#117)
const site = useGeoSite()
useHead({ titleTemplate: null, script: ldScript(organizationLd(site)) })
</script>

<template>
  <div>
    <section class="mx-auto max-w-5xl px-4 pt-10 pb-6 sm:pt-16">
      <p class="text-sm text-theme-muted mb-2">
        Senchi and the Volta · about two hours from Accra
      </p>
      <h1 class="font-heading text-3xl sm:text-5xl leading-tight max-w-2xl">
        What are you celebrating or escaping?
      </h1>
      <p class="mt-4 text-base sm:text-lg text-theme-muted max-w-2xl">
        Pick an occasion. We arrange the driver, the boat, the food and the stay with licensed local partners, and you pay in one go by mobile money or card.
      </p>
      <p v-if="!config.bookingOpen" class="mt-4 text-sm">
        Booking opens in {{ config.bookingOpensText }}. Join any occasion's list to hear first.
      </p>
    </section>

    <section id="occasions" class="mx-auto max-w-5xl px-4 scroll-mt-20" aria-label="Occasions">
      <ul class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <li v-for="t in bookable" :key="t.slug">
          <ThemeScope :slug="t.slug" :tokens="t.tokens" as="div" class="h-full rounded-theme border border-theme-border">
            <NuxtLink :to="`/${t.slug}`" class="block h-full p-5 rounded-theme focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-theme-accent">
              <h2 class="font-heading text-xl">
                {{ t.name }}
              </h2>
              <p v-if="t.tagline" class="mt-1 text-sm text-theme-muted">
                {{ t.tagline }}
              </p>
              <span class="mt-4 inline-flex items-center gap-1 text-sm font-medium text-theme-accent">
                See the trip <UIcon name="i-lucide-arrow-right" class="size-4" />
              </span>
            </NuxtLink>
          </ThemeScope>
        </li>
      </ul>

      <h2 v-if="comingSoon.length" class="font-heading text-xl mt-10 mb-3">
        Coming soon
      </h2>
      <ul class="grid gap-3 sm:grid-cols-3">
        <li v-for="t in comingSoon" :key="t.slug">
          <ThemeScope :slug="t.slug" :tokens="t.tokens" as="div" class="h-full rounded-theme border border-theme-border">
            <NuxtLink :to="`/${t.slug}`" class="block h-full p-4 rounded-theme">
              <h3 class="font-heading text-lg">
                {{ t.name }}
              </h3>
              <p class="mt-1 text-sm text-theme-muted">
                Join the list
              </p>
            </NuxtLink>
          </ThemeScope>
        </li>
      </ul>
    </section>

    <section class="mx-auto max-w-5xl px-4 mt-12" aria-label="How it works">
      <h2 class="font-heading text-xl mb-4">
        How it works
      </h2>
      <ol class="grid gap-4 sm:grid-cols-3 text-sm">
        <li class="rounded-theme bg-theme-surface p-4">
          <p class="font-semibold mb-1">1. Choose the occasion</p>
          <p class="text-theme-muted">Each one comes with a ready plan: transport, activity and food.</p>
        </li>
        <li class="rounded-theme bg-theme-surface p-4">
          <p class="font-semibold mb-1">2. Make it yours</p>
          <p class="text-theme-muted">Pick the date and group size, then add or swap items.</p>
        </li>
        <li class="rounded-theme bg-theme-surface p-4">
          <p class="font-semibold mb-1">3. Pay and go</p>
          <p class="text-theme-muted">Mobile money or card. Your plan and every contact come to you on WhatsApp.</p>
        </li>
      </ol>
    </section>
  </div>
</template>
