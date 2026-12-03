/**
 * Themes layer (#25): theme look tokens and re-skinning.
 * docs/code/21-theme-skins.md
 */
export default defineNuxtConfig({
  // Self-host every theme font (TRD: no third-party font requests at run
  // time). The files come from the @fontsource packages in package.json
  // (the npm provider, #239): the build needs no network and is the same in
  // CI, on Railway and on a laptop. @nuxt/fonts serves them from /_nuxt/fonts.
  fonts: {
    providers: { google: false, googleicons: false, bunny: false, fontshare: false, fontsource: false, adobe: false },
    npm: { remote: false },
    // Only what the site shows (#239): upright faces and the Latin subsets
    // (latin-ext has the cedi sign). Every face is an @font-face rule inlined
    // in every page; all subsets and italics made pages 75 KB heavier. A page
    // downloads only the weights its text uses, one small file each.
    defaults: { styles: ['normal'], subsets: ['latin', 'latin-ext'] },
    families: [
      { name: 'Outfit', weights: [400, 600, 700], global: true, provider: 'npm' },
      { name: 'Inter', weights: [400, 500, 600, 700], global: true, provider: 'npm' },
      { name: 'Cormorant Garamond', weights: [500, 600, 700], global: true, provider: 'npm' },
      { name: 'Source Sans 3', weights: [400, 600, 700], global: true, provider: 'npm' },
      { name: 'Plus Jakarta Sans', weights: [400, 500, 600, 700, 800], global: true, provider: 'npm' },
      { name: 'DM Serif Display', weights: [400], global: true, provider: 'npm' },
      { name: 'Source Serif 4', weights: [400, 600], global: true, provider: 'npm' },
      { name: 'Fraunces', weights: [500, 600, 700], global: true, provider: 'npm' }
    ]
  }
})
