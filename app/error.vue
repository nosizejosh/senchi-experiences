<script setup lang="ts">
/**
 * The error page (#181). A missing page gets a lost paper boat on the Volta,
 * in the guide's voice, with three ways back: the start, the occasions, or
 * telling me what they were after (TellMe, in place). Anything else is my
 * fault, said plainly, with Try again.
 */
import type { NuxtError } from '#app'

const props = defineProps<{ error: NuxtError }>()
const notFound = computed(() => props.error.statusCode === 404)
const staff = computed(() => import.meta.client && location.pathname.startsWith('/admin'))

// This page stands in for app.vue, which says the language on every other one (#937)
const locale = useSiteLocale()
useHead({ htmlAttrs: { lang: () => locale.value || 'en' } })
// It may be a funeral's link that has ended
useNoLine()
useSeoMeta({ title: () => (notFound.value ? 'Page not found' : 'Something went wrong'), robots: 'noindex' })

const home = () => clearError({ redirect: '/' })
const occasions = () => clearError({ redirect: '/#occasions' })
const retry = () => {
  clearError()
  if (import.meta.client) location.reload()
}
</script>

<template>
  <NuxtLayout name="guest">
    <section class="mx-auto max-w-2xl px-4 pb-16 pt-8 sm:pt-14">
      <div class="scene" aria-hidden="true">
        <svg viewBox="0 0 320 170" class="w-full overflow-hidden">
          <circle cx="262" cy="42" r="24" fill="var(--ds-sun)" />
          <g class="boat">
            <path d="M118 104h84l-14 18h-56z" fill="#fff" stroke="var(--ds-ink)" stroke-width="3" stroke-linejoin="round" />
            <path d="M160 104V52l32 44h-32" fill="#fff" stroke="var(--ds-ink)" stroke-width="3" stroke-linejoin="round" />
            <text x="168" y="88" font-size="22" font-weight="800" fill="var(--ds-mango)" font-family="inherit">?</text>
          </g>
          <path class="wave" d="M-53 118c27 0 27-8 53-8s27 8 53 8 27-8 53-8 27 8 53 8 27-8 54-8 26 8 53 8 27-8 53-8 27 8 54 8 27-8 53-8 26 8 53 8v52H-53z" fill="var(--ds-lagoon)" opacity=".85" />
          <path d="M0 140c27 0 27-7 53-7s27 7 53 7 27-7 54-7 26 7 53 7 27-7 53-7 27 7 54 7v30H0z" fill="var(--ds-lagoon-deep)" />
        </svg>
      </div>

      <template v-if="notFound">
        <p class="mt-6 text-sm font-semibold text-ds-ink-muted">404</p>
        <h1 class="mt-1 font-heading text-4xl font-extrabold leading-tight tracking-[-0.03em] sm:text-5xl">
          This page drifted downstream.
        </h1>
        <p class="mt-3 text-lg text-ds-ink-muted">
          I looked up and down the Volta and couldn't find it. The link may be old, or there's a small typo in it.
        </p>
        <div class="mt-6 flex flex-wrap gap-3">
          <button type="button" class="btn is-main" @click="home">Back to the start</button>
          <button type="button" class="btn" @click="occasions">See the occasions</button>
          <!-- Loaded afresh, as every way from a guest page to the back office is: this page left the icon library out (#1175) -->
          <NuxtLink v-if="staff" to="/admin" external class="btn">Back office</NuxtLink>
        </div>
        <h2 class="mt-10 font-heading text-lg font-bold">Or tell me what you were looking for</h2>
        <TellMe input-id="tell-me-lost" class="mt-3" placeholder="A boat cruise for six next Saturday" />
      </template>

      <template v-else>
        <h1 class="mt-6 font-heading text-4xl font-extrabold leading-tight tracking-[-0.03em]">
          Something went wrong on my side.
        </h1>
        <p class="mt-3 text-lg text-ds-ink-muted">
          It's not you. Give it a moment and try again; your plans are still saved on this phone.
        </p>
        <div class="mt-6 flex flex-wrap gap-3">
          <button type="button" class="btn is-main" @click="retry">Try again</button>
          <button type="button" class="btn" @click="home">Back to the start</button>
        </div>
      </template>
    </section>
  </NuxtLayout>
</template>

<style scoped>
.scene { max-width: 22rem; overflow: hidden; border-radius: 0 0 var(--ds-radius-l) var(--ds-radius-l); }
.boat { animation: bob 3.2s ease-in-out infinite; transform-origin: 160px 112px; }
.wave { animation: drift 6s ease-in-out infinite alternate; }
@keyframes bob { 0%, 100% { transform: translateY(0) rotate(-3deg); } 50% { transform: translateY(-5px) rotate(3deg); } }
@keyframes drift { from { transform: translateX(-6px); } to { transform: translateX(6px); } }
.btn { display: inline-flex; align-items: center; min-height: 2.75rem; padding: 0 1.125rem; border: 1px solid var(--ds-line); border-radius: var(--ds-radius-pill); background: var(--ds-surface-raised); font-weight: 700; }
.btn.is-main { border-color: transparent; background: var(--ds-primary); color: var(--ds-on-primary); }
.btn.is-main:hover { background: var(--ds-primary-hover); }
.btn:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) {
  .boat, .wave { animation: none; }
}
</style>
