<script setup lang="ts">
/** Whom I can write to after a yes, and the chats that are closed, which can still be read and reported (#982) */
import type { ChatCard } from '../../server/utils/aroundChat'

defineProps<{ chats: ChatCard[], code: string, token: string }>()
</script>

<template>
  <section v-if="chats.length" class="mt-6" aria-labelledby="ar-chats">
    <h2 id="ar-chats" class="text-xl font-extrabold">{{ chats.length === 1 ? 'Your chat' : 'Your chats' }}</h2>
    <ul class="mt-2">
      <li v-for="c in chats" :key="c.id">
        <NuxtLink :to="{ path: `/around/${code}/chat/${c.id}`, query: { token } }" class="chat">
          <span><b class="block">{{ c.open ? `Write to ${c.firstName}` : c.firstName }}</b><span class="text-sm">{{ c.open ? (c.unread ? `${c.unread} new ${c.unread === 1 ? 'message' : 'messages'}` : 'Here, with no numbers shared') : 'Closed. You can still read it, or report it.' }}</span></span>
          <span aria-hidden="true">→</span>
        </NuxtLink>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.chat { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; min-height: 60px; padding: 0.5rem 0; border-bottom: 1px solid var(--ds-line); }
.chat:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
