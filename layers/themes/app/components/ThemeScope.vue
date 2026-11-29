<script setup lang="ts">
/**
 * Re-skins everything inside it with a theme's tokens (#25). Use it for a
 * part of a page (previews, cards); for a whole guest page use
 * useThemeSkin(), which puts the same variables on <html>.
 */
const props = defineProps<{
  /** Theme slug, written to data-theme for styling and tests */
  slug: string
  tokens: Partial<ThemeTokens> | null | undefined
  /** Element to render; a div by default */
  as?: string
}>()

const style = computed(() => themeStyle(props.tokens))
</script>

<template>
  <component :is="as ?? 'div'" :data-theme="slug" :style="style" class="theme-scope">
    <slot />
  </component>
</template>
