<script setup lang="ts">
/** A gate in small (#1307, design D): the road beside the photo, and where it is, on a product's page and the day itself. The road comes with the page; the photo when it is scrolled to */
import { gateLook, gateWhere, hasRoad, type GateView } from '../../shared/utils/gate'

const props = defineProps<{ gate: GateView }>()
const parts = computed(() => {
  const all = gateWhere(props.gate)
  const cut = all.lastIndexOf(', on your ')
  return cut < 0 ? { where: all, side: '' } : { where: all.slice(0, cut), side: `${`On your ${props.gate.side}`}${props.gate.from ? ` from ${props.gate.from}` : ''}.` }
})
</script>

<template>
  <div class="gc">
    <div class="gc-top">
      <svg v-if="hasRoad(gate)" viewBox="0 0 184 160" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <rect width="184" height="160" fill="#f6e3cb" /><rect y="92" width="184" height="46" fill="#dba47b" /><rect y="98" width="184" height="34" fill="#67645f" /><path d="M0 115h184" stroke="#fff" stroke-width="3" stroke-dasharray="14 12" />
        <g :transform="gate.place === 'before' ? 'translate(84 24)' : 'translate(12 24)'"><path d="M10 30l36-22 36 22v32H10z" fill="#0b7a78" /><path d="M38 62V42h16v20z" fill="#fff" /><path d="M0 62h92" stroke="#a8582f" stroke-width="6" /></g>
        <path :d="gate.place === 'before' ? 'M16 115h48' : 'M62 115h96'" stroke="var(--ds-primary)" stroke-width="8" stroke-linecap="round" /><path :d="gate.place === 'before' ? 'M54 102l13 13-13 13' : 'M148 102l13 13-13 13'" fill="none" stroke="var(--ds-primary)" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" /><circle :cx="gate.place === 'before' ? 16 : 62" cy="115" r="9" fill="var(--ds-primary)" stroke="#fff" stroke-width="3" />
      </svg>
      <div class="gc-pic"><GatePicture :gate="gate" /></div>
      <span v-if="gate.metres && gate.place === 'after'" class="gc-m" aria-hidden="true">{{ gate.metres }} m</span>
    </div>
    <div class="gc-words">
      <p class="gc-h">{{ parts.where }}</p>
      <p v-if="parts.side || gate.look" class="gc-s">{{ [parts.side, gateLook(gate)].filter(Boolean).join(' ') }}</p>
      <div v-if="$slots.default" class="gc-do"><slot /></div>
    </div>
  </div>
</template>

<style scoped>
.gc { overflow: hidden; border: 1px solid var(--ds-line); border-radius: var(--ds-radius-l); background: var(--ds-surface-raised); color: var(--ds-ink); }
.gc-top { position: relative; display: flex; height: 10.25rem; overflow: hidden; }
.gc-top > svg { flex: none; width: 52%; height: 100%; }
.gc-pic { flex: 1; min-width: 0; border-left: 4px solid #fff; }
.gc-pic:first-child { border-left: 0; }
.gc-m { position: absolute; left: 40%; top: 36%; transform: translateX(-50%); padding: 0.125rem 0.5rem; border-radius: 999px; background: #fff; color: #222; font-size: 0.875rem; font-weight: 800; }
.gc-words { padding: 0.875rem 1rem 1rem; }
.gc-h { font-size: 1.125rem; font-weight: 700; line-height: 1.35; }
.gc-s { margin-top: 0.125rem; font-size: 0.875rem; line-height: 1.4; color: var(--ds-ink-muted); }
.gc-do { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-top: 0.875rem; }
.gc-do :slotted(a), .gc-do :slotted(button) { flex: 1; display: flex; align-items: center; justify-content: center; min-height: 3rem; padding: 0 0.875rem; border: 1px solid var(--ds-line-strong); border-radius: 0.75rem; background: var(--ds-surface-raised); color: var(--ds-ink); font-size: 0.9375rem; font-weight: 700; white-space: nowrap; }
.gc-do :slotted(a:focus-visible), .gc-do :slotted(button:focus-visible) { outline: 3px solid var(--ds-focus); outline-offset: 2px; }
</style>
