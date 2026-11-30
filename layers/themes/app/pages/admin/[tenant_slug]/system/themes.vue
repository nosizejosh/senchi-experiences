<script setup lang="ts">
/**
 * System → Themes (#25): every bookable and interest-list theme re-skinned
 * with its own tokens, so 82Brands can check the look before guest pages use
 * it. Sys-admins only (server middleware refuses everyone else, D27). The
 * data is the public /api/themes list.
 */
interface ThemeCard {
  slug: string
  name: string
  status: 'bookable' | 'interest'
  bookingMode: string | null
  tokens: ThemeTokens
  tagline: string | null
  summary: string | null
}

const { data: themes, status, error, refresh } = await useFetch<ThemeCard[]>('/api/themes', { default: () => [] })

const ratio = (a: string, b: string) => contrastRatio(a, b).toFixed(1)
const muted = (t: ThemeTokens) => themeCssVars(t)['--theme-muted'] as string

const BOOKING: Record<string, string> = {
  instant: 'Instant',
  on_request: 'On request',
  quote: 'Quote',
  mixed: 'Instant and on request'
}
</script>

<template>
  <div class="p-4 sm:p-6 space-y-6">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 class="text-xl font-semibold text-highlighted">
          Themes
        </h1>
        <p class="text-sm text-muted max-w-2xl">
          Each card is drawn with that theme's own colours, fonts and corners, the way its guest pages will look.
          The wording and looks come from <code>seeds/themes.json</code>; change them there by pull request.
          Contrast figures are WCAG ratios; 4.5 or more passes AA.
        </p>
      </div>
      <UButton icon="i-lucide-refresh-cw" color="neutral" variant="outline" :loading="status === 'pending'" @click="refresh()">
        Reload
      </UButton>
    </div>

    <UAlert v-if="error" color="error" variant="subtle" title="Could not load the themes" :description="error.message" />
    <UAlert
      v-else-if="status === 'success' && !themes.length"
      color="warning"
      variant="subtle"
      title="No themes in the database yet"
      description="They load with the seeds after each migration (migrate.yml)."
    />

    <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <ThemeScope
        v-for="t in themes"
        :key="t.slug"
        :slug="t.slug"
        :tokens="t.tokens"
        class="rounded-theme border border-theme-border p-5 flex flex-col gap-4"
      >
        <div class="flex items-start justify-between gap-2">
          <h2 class="font-heading text-2xl leading-tight text-theme-ink">
            {{ t.name }}
          </h2>
          <UBadge :color="t.status === 'bookable' ? 'primary' : 'neutral'" variant="subtle" class="shrink-0">
            {{ t.status === 'bookable' ? 'Bookable' : 'Interest list' }}
          </UBadge>
        </div>

        <p v-if="t.tagline" class="text-base">
          {{ t.tagline }}
        </p>
        <p v-if="t.summary" class="text-sm text-theme-muted line-clamp-3">
          {{ t.summary }}
        </p>

        <div class="rounded-theme bg-theme-surface p-3 text-sm space-y-1">
          <p class="font-heading text-lg">
            {{ t.status === 'bookable' ? (BOOKING[t.bookingMode ?? ''] ?? 'Booking') : 'Tell me when it opens' }}
          </p>
          <p class="text-theme-muted">
            {{ t.tokens.headingFont }} / {{ t.tokens.bodyFont }} · corners {{ t.tokens.radius }}
          </p>
        </div>

        <div class="flex flex-wrap gap-2 mt-auto">
          <UButton :label="t.status === 'bookable' ? 'Plan this trip' : 'Join the list'" />
          <UButton label="See what's included" variant="outline" />
        </div>

        <dl class="grid grid-cols-3 gap-2 text-xs text-theme-muted">
          <div>
            <dt>Text</dt>
            <dd class="font-medium text-theme-ink">
              {{ ratio(t.tokens.ink, t.tokens.background) }}
            </dd>
          </div>
          <div>
            <dt>Muted</dt>
            <dd class="font-medium text-theme-ink">
              {{ ratio(muted(t.tokens), t.tokens.background) }}
            </dd>
          </div>
          <div>
            <dt>Button</dt>
            <dd class="font-medium text-theme-ink">
              {{ ratio(t.tokens.accentInk, t.tokens.accent) }}
            </dd>
          </div>
        </dl>
      </ThemeScope>
    </div>
  </div>
</template>
