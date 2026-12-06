<script setup lang="ts">
/**
 * "?" for the page on screen (#332): opens the in-app manual at the section
 * the feature map names for this route, or the manual's home when there is
 * none the reader may open. Back office pages and the Test Lab only; guest
 * pages never use Nuxt UI (D52).
 */
// Its own small file, so /lab and the back office don't load the feature map's parser
import { routePattern } from '../../shared/utils/routePattern'

const props = defineProps<{ lab?: boolean }>()
const route = useRoute()
const to = computed(() => ({
  path: props.lab ? '/lab/help' : `/admin/${route.params.tenant_slug}/help`,
  query: { for: routePattern(route.matched.at(-1)?.path ?? route.path) }
}))
</script>

<template>
  <UButton :to="to" icon="i-lucide-circle-help" color="neutral" variant="ghost" aria-label="Help for this page" title="Help for this page" />
</template>
