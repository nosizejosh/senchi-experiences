import nuxtLayers from 'eslint-plugin-nuxt-layers'

export default [
  {
    plugins: {
      'nuxt-layers': nuxtLayers,
    },
    rules: {
      'nuxt-layers/layer-boundaries': [
        'error',
        {
          root: 'layers',
          aliases: ['#layers', '@layers'],
          layers: {
            // Shared cannot import from any other layer
            shared: [],
            // Feature layers can only import from shared
            auth: ['shared'],
            billing: ['shared'],
            files: ['shared'],
            admin: ['shared'],
            // App root can import from all layers (implicit)
          },
        },
      ],
    },
  },
]
