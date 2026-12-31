<script setup lang="ts">
/**
 * Build your own (#111): `/plan?mood=<mood>` opens an empty day with the mood
 * set, in the planner of the mood's first bookable occasion (`?own=<mood>`).
 * No mood (or an unknown one) is "your own day". It starts as a chat
 * (`chat=1`), and the guest's own words from Tell me (`said`) answer "what
 * for" (#111); `together=1` goes along (#1131). A redirect on the server,
 * so it costs the guest no extra page. docs/code/27-planner.md
 */
definePageMeta({ layout: 'guest', auth: false })

const route = useRoute()
const own = isOwnMood(route.query.mood) ? route.query.mood : 'day'
const { data: themes } = await useFetch<Array<{ slug: string, status: string }>>('/api/themes', { default: () => [], key: 'themes-list' })
const anchor = ownAnchor(own, themes.value)
if (!anchor) throw createError({ statusCode: 404, statusMessage: 'Nothing can be planned yet', fatal: true })
const said = typeof route.query.said === 'string' ? route.query.said.trim().slice(0, 120) : ''
/** The day Tell me understood (#1270), so the chat doesn't ask it again */
const on = typeof route.query.on === 'string' && isIsoDate(route.query.on) ? route.query.on : null
await navigateTo(`${ownLink(anchor, own)}&chat=1${said ? `&said=${encodeURIComponent(said)}` : ''}${on ? `&on=${on}` : ''}${route.query.together === '1' ? '&together=1' : ''}`, { redirectCode: 302, replace: true })
</script>

<template>
  <div />
</template>
