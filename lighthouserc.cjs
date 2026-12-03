/**
 * Lighthouse gate (#115, D52), run by the smoke test against the production
 * build: a mobile profile (Lighthouse's default: a mid-range phone on a slow
 * 4G connection) on the home page, both doors, the planner, a stay and an
 * experience, Saved and every occasion page.
 *
 * Fails a pull request when accessibility is under 95, SEO under 100 on a
 * page search engines should index, or performance under the floor in D52.
 * Performance under 90 is a warning until #239 brings every page there; then
 * the floor becomes 90.
 */
const { readFileSync } = require('node:fs')
const base = process.env.LHCI_BASE || 'http://localhost:3000'
const themes = JSON.parse(readFileSync(`${__dirname}/seeds/themes.json`, 'utf8')).themes.map(t => `/${t.slug}`)
const extra = (process.env.LHCI_EXTRA || '').split(' ').filter(Boolean)
const pages = ['/', '/?start=stays', '/plan/lake-day-out', '/saved', ...extra, ...themes]
// Not meant for search engines (noindex): no SEO score asked of them
const noindex = '.*/(plan/[^/]+|saved)(\\?.*)?$'

module.exports = {
  ci: {
    collect: {
      url: pages.map(p => base + p),
      numberOfRuns: 1,
      settings: {
        chromeFlags: '--headless=new --no-sandbox',
        onlyCategories: ['performance', 'accessibility', 'seo', 'best-practices'],
        // Photos come from Unsplash; the gate measures our own code
        blockedUrlPatterns: ['images.unsplash.com']
      }
    },
    assert: {
      assertMatrix: [
        {
          matchingUrlPattern: '.*',
          assertions: {
            'categories:accessibility': ['error', { minScore: 0.95 }],
            'categories:performance': ['error', { minScore: 0.65 }],
            'categories:best-practices': ['warn', { minScore: 0.9 }]
          }
        },
        {
          matchingUrlPattern: `^(?!${noindex}).*$`,
          assertions: { 'categories:seo': ['error', { minScore: 1 }] }
        },
        {
          matchingUrlPattern: '.*',
          assertions: {
            'performance-budget-warning': 'off',
            'resource-summary:script:size': ['warn', { maxNumericValue: 204800 }],
            'largest-contentful-paint': ['warn', { maxNumericValue: 2500 }],
            'total-blocking-time': ['warn', { maxNumericValue: 300 }],
            'cumulative-layout-shift': ['error', { maxNumericValue: 0.1 }]
          }
        }
      ]
    },
    upload: { target: 'filesystem', outputDir: '.lighthouseci/reports' }
  }
}
