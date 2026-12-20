<script setup lang="ts">
/**
 * System → Themes (#25, #124): every theme, hidden ones too, re-skinned with
 * its own tokens, with whether it has unpublished edits. Each card opens the
 * editor. Sys-admins only (server middleware refuses everyone else, D27).
 */
interface ThemeCard {
  slug: string
  name: string
  status: 'bookable' | 'interest' | 'hidden'
  order: number
  tokens: ThemeTokens
  tagline: string | null
  hasDraft: boolean
  version: number | null
  /** A bookable theme's bundle products not on sale (#428, D135): guests see those stops without a price */
  unpublishedBundle: Array<{ product: string, label: string, reason: string }>
}

const route = useRoute()
const { data: themes, status, error, refresh } = await useFetch<ThemeCard[]>('/api/admin/themes', { default: () => [] })
const STATUS: Record<ThemeCard['status'], string> = { bookable: 'Bookable', interest: 'Interest list', hidden: 'Hidden' }

const ratio = (a: string, b: string) => contrastRatio(a, b).toFixed(1)
const muted = (t: ThemeTokens) => themeCssVars(t)['--theme-muted'] as string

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
          Open a theme to edit its wording, photos, look, bundle, add-ons and status. Edits wait in a draft until you publish them.
          A theme you haven't published here still comes from <code>seeds/themes.json</code>.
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
          <div class="flex flex-col items-end gap-1 shrink-0">
            <UBadge :color="t.status === 'bookable' ? 'success' : 'neutral'" variant="subtle">
              {{ STATUS[t.status] }}
            </UBadge>
            <UBadge v-if="t.hasDraft" color="warning" variant="subtle">
              Unpublished edits
            </UBadge>
            <UBadge v-if="t.unpublishedBundle.length" color="error" variant="subtle">
              {{ t.unpublishedBundle.length }} bundle {{ t.unpublishedBundle.length === 1 ? 'item' : 'items' }} not on sale
            </UBadge>
          </div>
        </div>
        <p v-if="t.unpublishedBundle.length" class="rounded-theme bg-theme-surface p-3 text-sm text-theme-ink">
          Bookable, but guests see {{ t.unpublishedBundle.map(b => b.label).join(', ') }} without a price: publish {{ t.unpublishedBundle.length === 1 ? 'it' : 'them' }} in Catalogue, or take {{ t.unpublishedBundle.length === 1 ? 'it' : 'them' }} out of the bundle in the editor.
        </p>

        <p v-if="t.tagline" class="text-base">
          {{ t.tagline }}
        </p>
        <div class="rounded-theme bg-theme-surface p-3 text-sm space-y-1">
          <p class="text-theme-muted">
            {{ t.tokens.headingFont }} / {{ t.tokens.bodyFont }} · corners {{ t.tokens.radius }}
          </p>
          <p class="text-theme-muted">
            {{ t.version ? `Version ${t.version}, published here` : 'From the seed file' }}
          </p>
        </div>

        <div class="flex flex-wrap gap-2 mt-auto">
          <UButton :to="`/admin/${route.params.tenant_slug}/system/themes/${t.slug}`" label="Edit" icon="i-lucide-pencil" />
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
    <!-- The terms an occasion with no policy of its own is sold under (#659, D272) -->
    <AdminRuleSettings group="launch-terms" />
  </div>
</template>
