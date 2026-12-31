// Nuxt UI in the back office (guest pages don't load it, #243)
export default defineAppConfig({
  ui: {
    // A sheet's close button lies over the end of its header, so a title long enough to fill its line ran under it
    // (#1284). `sm:pe-14` too: Nuxt UI's own `sm:px-6` would take the room back on a laptop. `ui-sweep.mjs` measures it
    slideover: { slots: { header: 'pe-14 sm:pe-14' } },
    modal: { slots: { header: 'pe-14 sm:pe-14' } },
    alert: {
      slots: {
        // Nuxt UI dims an alert's description to 90%, which takes coloured text on its tint under AA
        // (warning 4.2:1, primary 4.1:1, found by axe on the back office, #471)
        description: 'opacity-100'
      }
    },
    button: {
      // Nuxt UI fades a solid button to 75% of its colour under the pointer and while pressed. Its label on that is
      // 3.6:1 to 4.3:1 on our light surfaces, under AA (#1059, D422). The design system's hover colours go the other
      // way: darker in light mode, lighter in dark. `tests/unit/themes/design-system.test.ts` keeps one for each
      // solid colour the back office uses
      compoundVariants: [
        // --ui-primary-hover is primary-hover, except in a theme preview, where the button is the occasion's colour (backoffice.css)
        { color: 'primary', variant: 'solid', class: 'hover:bg-(--ui-primary-hover) active:bg-(--ui-primary-hover)' },
        { color: 'error', variant: 'solid', class: 'hover:bg-(--ds-danger-hover) active:bg-(--ds-danger-hover)' },
        { color: 'success', variant: 'solid', class: 'hover:bg-(--ds-success-hover) active:bg-(--ds-success-hover)' },
        { color: 'warning', variant: 'solid', class: 'hover:bg-(--ds-warning-hover) active:bg-(--ds-warning-hover)' }
      ]
    }
  }
})
