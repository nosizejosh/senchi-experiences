<script setup lang="ts">
/**
 * A drawing for a place with no photo (#1128), one for each kind: flat shapes
 * in the design system's own colours, the sun always in it. Drawn on the
 * server and never hydrated, so a page carries only the one it shows. A kind
 * somebody added gets the road, as an area only just started does.
 */
const props = defineProps<{ kind: string }>()
const SAYS: Record<string, string> = {
  water: 'a fisherman standing in a canoe on a wide river, the sun low behind the hills',
  craft: 'a clay pot on a bench with a string of beads beside it',
  food: 'a pot over a fire on three stones, the sun going down behind it',
  farm: 'a palm tree over rows of crops, hills behind',
  culture: 'a pair of tall drums with their sticks, the sun between them',
  nature: 'hills one behind another with two birds over them',
  nightlife: 'lamps strung over a table at night, the moon up',
  play: 'a kite high over the hills',
  stay: 'a small house under a tree with its window lit'
}
const scene = computed(() => Object.hasOwn(SAYS, props.kind) ? props.kind : 'road')
const label = computed(() => `Drawn: ${SAYS[scene.value] ?? 'a road, walked for the first stretch and dotted after that'}`)
</script>

<template>
  <svg viewBox="0 0 390 250" class="gd" preserveAspectRatio="xMidYMid slice" role="img" :aria-label="label">
    <rect width="390" height="250" class="calm" />
    <g v-if="scene === 'water'">
      <circle cx="276" cy="92" r="46" class="sun" /><path d="M0 104C48 70 92 74 140 98S226 128 268 108S346 76 390 92V140H0Z" class="deep" /><rect y="132" width="390" height="118" class="lagoon" />
      <path d="M250 146h54M262 160h32M256 174h44" class="l-sun" stroke-width="5" /><path d="M24 158h46M44 226h70M310 212h56M14 196h22M330 236h40" class="l-white" stroke-width="3" />
      <path d="M172 104L124 226" class="l-ink" stroke-width="4" /><circle cx="160" cy="102" r="10" class="ink" /><path d="M150 116C158 111 168 113 170 122L174 148L172 188H148L150 150L146 126C146 121 147 118 150 116Z" class="ink" /><path d="M152 126L146 142L158 146" class="l-ink" stroke-width="7" />
      <path d="M74 176C116 190 216 190 260 174C250 200 226 208 168 208C110 208 84 200 74 176Z" class="ink" /><path d="M92 189C130 197 202 197 243 188" class="l-sun" stroke-width="3" />
    </g>
    <g v-else-if="scene === 'craft'">
      <circle cx="92" cy="84" r="42" class="sun" /><path d="M0 192H390V250H0Z" class="deep" /><path d="M0 192H390" class="l-ink" stroke-width="6" />
      <path d="M168 84H232L226 102C262 114 276 142 264 168C258 182 248 190 236 192H164C152 190 142 182 136 168C124 142 138 114 174 102Z" class="ink" /><path d="M138 142C172 152 228 152 262 142" class="l-sun" stroke-width="7" /><path d="M140 158C174 168 226 168 260 158" class="l-lagoon" stroke-width="4" />
      <path d="M282 178C296 214 342 214 360 176" class="l-ink" stroke-width="3" /><circle cx="286" cy="188" r="8" class="sun" /><circle cx="300" cy="202" r="9" class="lagoon" /><circle cx="320" cy="207" r="10" class="sun" /><circle cx="340" cy="200" r="9" class="lagoon" /><circle cx="354" cy="186" r="8" class="sun" />
    </g>
    <g v-else-if="scene === 'food'">
      <circle cx="292" cy="98" r="48" class="sun" /><path d="M0 128C70 96 120 120 190 126S320 104 390 124V250H0Z" class="lagoon" /><path d="M0 196H390V250H0Z" class="deep" />
      <path d="M118 118H242L234 128C250 150 242 178 222 186H138C118 178 110 150 126 128Z" class="ink" /><path d="M118 118H242" class="l-sun" stroke-width="6" />
      <path d="M154 100C146 88 162 78 154 64M180 96C172 82 188 72 180 56M206 100C198 88 214 78 206 64" class="l-ink" stroke-width="4" />
      <path d="M168 210C164 198 174 194 176 184C184 192 194 198 190 210Z" class="sun" /><path d="M112 214a20 15 0 1 0 40 0a20 15 0 1 0 -40 0M208 214a20 15 0 1 0 40 0a20 15 0 1 0 -40 0" class="ink" />
    </g>
    <g v-else-if="scene === 'farm'">
      <circle cx="86" cy="84" r="44" class="sun" /><path d="M0 130C60 96 130 112 190 126S320 96 390 116V180H0Z" class="lagoon" /><path d="M0 156H390V250H0Z" class="deep" />
      <path d="M-10 250L150 158M70 250L176 158M150 250L202 158M240 250L230 158M330 250L258 158M420 250L286 158" class="l-sun" stroke-width="5" stroke-dasharray="2 13" />
      <path d="M292 190C298 150 294 112 284 78" class="l-ink" stroke-width="10" /><path d="M284 80C262 60 238 62 222 82M284 80C258 76 242 92 238 112M284 80C306 56 334 62 346 82M284 80C312 76 326 92 330 114M284 80C282 58 290 46 306 40" class="l-ink" stroke-width="8" />
    </g>
    <g v-else-if="scene === 'culture'">
      <circle cx="196" cy="86" r="44" class="sun" /><path d="M0 200H390V250H0Z" class="deep" />
      <path d="M92 104H176L166 158C162 176 168 190 176 208H92C100 190 106 176 102 158Z" class="ink" /><path d="M214 104H298L288 158C284 176 290 190 298 208H214C222 190 228 176 224 158Z" class="ink" />
      <path d="M90 104H178M212 104H300" class="l-lagoon" stroke-width="10" /><path d="M98 122L112 146L126 122L140 146L154 122L168 146M220 122L234 146L248 122L262 146L276 122L290 146" class="l-sun" stroke-width="3" />
      <path d="M150 88L74 46M240 88L316 46" class="l-ink" stroke-width="6" /><path d="M150 88L158 76M240 88L232 76" class="l-ink" stroke-width="6" />
    </g>
    <g v-else-if="scene === 'nature'">
      <circle cx="282" cy="80" r="42" class="sun" /><path d="M0 142C60 76 112 92 160 128S270 150 312 112S366 92 390 102V250H0Z" class="lagoon" /><path d="M0 176C72 140 128 158 196 180S324 174 390 142V250H0Z" class="deep" /><path d="M0 222C90 196 166 208 236 222S342 222 390 206V250H0Z" class="ink" />
      <path d="M92 66C100 56 110 56 116 66C122 56 132 56 140 66M164 42C170 34 178 34 182 42C186 34 194 34 200 42" class="l-ink" stroke-width="4" />
      <path d="M70 216V176" class="l-ink" stroke-width="6" /><path d="M70 130C88 130 98 146 94 160C100 172 88 184 70 184S40 172 46 160C42 146 52 130 70 130Z" class="ink" />
    </g>
    <g v-else-if="scene === 'nightlife'">
      <rect width="390" height="250" class="ink" /><circle cx="318" cy="48" r="24" class="sun" /><circle cx="307" cy="41" r="22" class="ink" /><path d="M0 190H390V250H0Z" class="deep" />
      <path d="M0 62C66 122 130 122 196 74S330 116 390 92" class="l-white" stroke-width="3" /><circle cx="35" cy="98" r="10" class="sun" /> <circle cx="82" cy="116" r="10" class="sun" /> <circle cx="129" cy="115" r="10" class="sun" /> <circle cx="180" cy="94" r="10" class="sun" /> <circle cx="246" cy="69" r="10" class="sun" /> <circle cx="305" cy="87" r="10" class="sun" /> <circle cx="362" cy="105" r="10" class="sun" />
      <path d="M120 170H270" class="l-sun" stroke-width="9" /><path d="M150 174L138 232M240 174L252 232" class="l-sun" stroke-width="5" /><path d="M166 166V146M224 166V146M158 146H174M216 146H232" class="l-white" stroke-width="5" />
    </g>
    <g v-else-if="scene === 'play'">
      <circle cx="84" cy="88" r="42" class="sun" /><path d="M0 184C64 148 130 162 196 184S330 196 390 162V250H0Z" class="lagoon" /><path d="M0 218C90 196 180 212 250 222S352 220 390 210V250H0Z" class="deep" />
      <path d="M252 32L304 70L268 128L220 82Z" class="ink" /><path d="M252 32L268 128M220 82L304 70" class="l-sun" stroke-width="4" /><path d="M268 128C250 158 276 168 246 190S196 194 182 214" class="l-ink" stroke-width="3" /><path d="M254 160l16 4l-6 -12zM256 182l-16 -2l8 12z" class="sun" />
    </g>
    <g v-else-if="scene === 'stay'">
      <circle cx="74" cy="88" r="40" class="sun" /><path d="M0 150C70 116 130 130 200 148S330 130 390 142V250H0Z" class="lagoon" /><path d="M0 206H390V250H0Z" class="deep" />
      <path d="M128 132H262V210H128Z" class="ink" /><path d="M108 138L195 82L282 138Z" class="ink" /><path d="M150 154H182V182H150Z" class="sun" /><path d="M214 210V160H240V210Z" class="lagoon" /><path d="M166 154V182M150 168H182" class="l-ink" stroke-width="4" />
      <path d="M322 210V130" class="l-ink" stroke-width="9" /><path d="M322 54C350 54 364 78 358 98C368 116 350 138 322 138S276 116 286 98C280 78 294 54 322 54Z" class="ink" />
    </g>
    <g v-else>
      <path d="M0 190C66 176 120 206 196 194S326 170 390 184V250H0Z" class="lagoon" /><path d="M122 120C174 86 214 150 268 116S344 74 390 88" class="l-grey" stroke-width="5" stroke-dasharray="1 15" /><path d="M0 150C44 156 80 148 122 120" class="l-ink" stroke-width="6" /><circle cx="122" cy="120" r="13" class="sun" stroke="var(--ds-ink)" stroke-width="4" />
    </g>
  </svg>
</template>

<style scoped>
.gd { display: block; width: 100%; height: 100%; }
.calm { fill: var(--ds-calm); } .sun { fill: var(--ds-sun); } .deep { fill: var(--ds-lagoon-deep); } .lagoon { fill: var(--ds-lagoon); } .ink { fill: var(--ds-ink); }
[class^="l-"] { fill: none; stroke-linecap: round; stroke-linejoin: round; }
.l-sun { stroke: var(--ds-sun); } .l-ink { stroke: var(--ds-ink); } .l-lagoon { stroke: var(--ds-lagoon); } .l-grey { stroke: var(--ds-line-strong); } .l-white { stroke: #fff; stroke-opacity: 0.6; }
</style>
