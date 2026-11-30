/**
 * Themes layer (#25): theme look tokens and re-skinning.
 * docs/code/21-theme-skins.md
 */
export default defineNuxtConfig({
  // Self-host every theme font (TRD: no third-party font requests at run
  // time). @nuxt/fonts downloads them at build and serves them from /_fonts.
  fonts: {
    families: [
      { name: 'Outfit', weights: [400, 600, 700], global: true },
      { name: 'Inter', weights: [400, 500, 600, 700], global: true },
      { name: 'Cormorant Garamond', weights: [500, 600, 700], global: true },
      { name: 'Source Sans 3', weights: [400, 600, 700], global: true },
      { name: 'Plus Jakarta Sans', weights: [400, 500, 600, 700, 800], global: true },
      { name: 'DM Serif Display', weights: [400], global: true },
      { name: 'Source Serif 4', weights: [400, 600], global: true },
      { name: 'Fraunces', weights: [500, 600, 700], global: true }
    ]
  }
})
