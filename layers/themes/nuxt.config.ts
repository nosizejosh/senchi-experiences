/**
 * Themes layer (#25): theme look tokens and re-skinning.
 * docs/code/21-theme-skins.md
 */
import { filterInlineFontsModule } from './build/fontSubsets'

export default defineNuxtConfig({
  hooks: {
    // Only the faces English text needs, in every page's inlined fonts (#248, build/fontSubsets.ts)
    'nitro:init'(nitro) {
      const virtual = nitro.options.virtual as Record<string, string | (() => string | Promise<string>)>
      const original = virtual['#nuxt-fonts-inline']
      if (!original) return
      virtual['#nuxt-fonts-inline'] = async () => filterInlineFontsModule(typeof original === 'function' ? await original() : original, ['Plus Jakarta Sans'])
    }
  },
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
    // Every face here is an @font-face rule inlined in every page (#248): each
    // family names its subsets so none of the package's Cyrillic, Greek or
    // Vietnamese faces come along, and occasion fonts carry only the weights
    // headings use (600 and 700; DM Serif Display has 400 only) and the Latin
    // subset: a heading's rare cedi sign falls back to the phone's font.
    families: [
      // The platform's own font: guest headings where no occasion sets one, and the back office (500 there)
      { name: 'Plus Jakarta Sans', weights: [400, 500, 600, 700, 800], subsets: ['latin', 'latin-ext'], global: true, provider: 'npm' },
      { name: 'Outfit', weights: [600, 700], subsets: ['latin'], global: true, provider: 'npm' },
      { name: 'Inter', weights: [600, 700], subsets: ['latin'], global: true, provider: 'npm' },
      { name: 'Cormorant Garamond', weights: [600, 700], subsets: ['latin'], global: true, provider: 'npm' },
      { name: 'DM Serif Display', weights: [400], subsets: ['latin'], global: true, provider: 'npm' },
      { name: 'Source Serif 4', weights: [600], subsets: ['latin'], global: true, provider: 'npm' },
      { name: 'Fraunces', weights: [600, 700], subsets: ['latin'], global: true, provider: 'npm' }
    ]
  }
})
