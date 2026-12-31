<script setup lang="ts">
/**
 * What's new (#333, D93): the release notes from docs/releases.md this
 * person may read, newest first, with what's on the test site now on top.
 * Testers see the test-plan sections to run again first.
 */
interface Group { label: string, html: string }
interface Release { version: string, unreleased: boolean, date: string | null, name: string, intro: string, retest: Group | null, groups: Group[] }

const { data } = await useFetch<{ releases: Release[] }>('/api/whats-new')
const releases = computed(() => data.value?.releases ?? [])
useHead({ title: 'What\'s new' })
</script>

<template>
  <div>
    <UPageHeader title="What's new" description="Changes to the app, newest first. What's on the test site but not released yet is at the top." />
    <p v-if="!releases.length" class="mt-6 text-muted">Nothing new for your account yet.</p>
    <UChangelogVersions v-else :indicator-motion="false" class="mt-6">
      <UChangelogVersion
        v-for="r in releases"
        :key="r.version"
        :title="r.unreleased ? 'On the test site now' : (r.name || r.version)"
        :date="r.date ?? undefined"
        :badge="r.unreleased ? 'Not released yet' : `Version ${r.version}`"
      >
        <template v-if="r.date" #date>
          <!-- Day month year, as in the notes (Nuxt UI's default is the US order) -->
          {{ new Date(`${r.date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) }}
        </template>
        <template #body>
          <!-- From docs/releases.md in this repository (D93), rendered on the server; never from user input -->
          <!-- eslint-disable vue/no-v-html -->
          <div class="whats-new space-y-5">
            <div v-if="r.intro" v-html="r.intro" />
            <UAlert v-if="r.retest" color="primary" variant="soft" icon="i-lucide-list-checks" title="Test again">
              <template #description>
                <div v-html="r.retest.html" />
              </template>
            </UAlert>
            <section v-for="(g, n) in r.groups" :key="`${n} ${g.label}`">
              <h3 class="mb-1 font-semibold text-highlighted">{{ g.label }}</h3>
              <div v-html="g.html" />
            </section>
          </div>
          <!-- eslint-enable vue/no-v-html -->
        </template>
      </UChangelogVersion>
    </UChangelogVersions>
  </div>
</template>

<style scoped>
.whats-new { line-height: 1.6; max-width: 72ch; }
.whats-new :deep(ul) { list-style: disc; padding-left: 1.25rem; }
.whats-new :deep(li) { margin: 0.2rem 0; }
.whats-new :deep(a) { color: var(--ui-primary); text-decoration: underline; text-underline-offset: 2px; }
.whats-new :deep(code) { font-size: 0.875em; padding: 0.1em 0.35em; border-radius: 0.25rem; background: var(--ui-bg-elevated); }
.whats-new :deep(strong) { font-weight: 600; }
</style>
