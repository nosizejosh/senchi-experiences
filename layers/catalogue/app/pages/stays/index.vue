<script setup lang="ts">
/**
 * The Stays door (#196, #1270, D469, D470), at an address of its own; its
 * first one, /?start=stays, leads here. What it shows is `StaysHome`.
 */
definePageMeta({ layout: 'guest', auth: false })

const appName = useSiteBrand().name
const site = useGeoSite()
useThemeSkin(null)
useSeoMeta({
  title: `${appName}: stays near the Volta, and what to do while you're there`,
  description: 'Lodges, flats and rooms near the Volta in Ghana, by town and by how long they take to reach by road. Say where and when: I show what is free and its price for your nights, and you pay by mobile money or card.',
  ogTitle: `${appName}: stays near the Volta`,
  ogType: 'website'
})
useHead({ titleTemplate: null, link: [{ rel: 'canonical', href: staysUrl(site) }], script: ldScript([breadcrumbLd(site, [{ name: 'Stays', path: '/stays' }])]) as never })
</script>

<template>
  <div>
    <!-- The two doors on phones; wide screens have them in the header (#196) -->
    <div class="mx-auto max-w-5xl px-4 pt-4 md:hidden">
      <StartDoors />
    </div>
    <StaysHome />
    <HowItWorks />
  </div>
</template>
