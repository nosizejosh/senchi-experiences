<script setup lang="ts">
/**
 * The organiser's reward on a shared plan (#1100, D493): what it takes and how
 * far the group is. The server says whether this trip has it and who has paid;
 * nothing here works out or shows an amount.
 */
import { rewardWords, type OrganiserRewardView } from '../../shared/utils/organiserReward'

const props = defineProps<{ reward: OrganiserRewardView }>()
const words = computed(() => rewardWords(props.reward))
const dots = computed(() => props.reward.state === 'counting' && props.reward.people <= 12)
</script>

<template>
  <section class="reward" :class="{ given: reward.state === 'given' }" aria-labelledby="g-reward-h">
    <h2 id="g-reward-h" class="font-extrabold">{{ words.title }}</h2>
    <p class="text-sm">{{ words.line }}</p>
    <span v-if="dots" class="dots" aria-hidden="true"><i v-for="n in reward.people" :key="n" :class="{ on: n <= reward.paid }" /></span>
  </section>
</template>

<style scoped>
.reward { padding: 0.875rem 1rem; border: 1px solid var(--ds-line-strong); border-radius: 20px; background: #fff; color: var(--ds-ink); }
.reward.given { border-color: transparent; background: var(--ds-calm); }
.dots { display: flex; gap: 6px; margin-top: 0.5rem; }
.dots i { width: 14px; height: 14px; border: 2px solid var(--theme-accent); border-radius: 999px; }
.dots i.on { background: var(--theme-accent); }
</style>
