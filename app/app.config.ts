// Nuxt UI in the back office (guest pages don't load it, #243)
export default defineAppConfig({
  ui: {
    alert: {
      slots: {
        // Nuxt UI dims an alert's description to 90%, which takes coloured text on its tint under AA
        // (warning 4.2:1, primary 4.1:1, found by axe on the back office, #471)
        description: 'opacity-100'
      }
    }
  }
})
