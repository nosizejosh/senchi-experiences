/**
 * Lighthouse gate (#115, D52), run by the smoke test against the production
 * build: a mobile profile (Lighthouse's default: a mid-range phone on a slow
 * 4G connection) on the home page, both doors, the planner (and one opened from a shared link, #808), a stay and an
 * experience, Saved and every occasion page. The smoke test runs it in two halves side by side (LHCI_PAGES).
 *
 * Fails a pull request when, on the median of three runs, performance is
 * under 90, accessibility under 95, or SEO under 100 on a page search
 * engines should index (D52, D53: these bars are hard and never lowered to
 * get a pull request through; fix the page instead), or when the first page
 * downloads more than 200 KB of compressed JavaScript (#827).
 */
const { readFileSync } = require('node:fs')
const base = process.env.LHCI_BASE || 'http://localhost:3000'
const themes = JSON.parse(readFileSync(`${__dirname}/seeds/themes.json`, 'utf8')).themes.map(t => `/${t.slug === 'stay-by-the-volta' ? 'stay-at-senchi' : t.slug}`) // its address isn't its id (D356)
const extra = (process.env.LHCI_EXTRA || '').split(' ').filter(Boolean)
const site = ['/', '/stays', '/stays/near/akosombo', '/plan/lake-day-out', '/plan/lake-day-out?with=test-kotoka-pickup', '/plan/lake-day-out/ideas', '/plan/anniversary-or-birthday?own=celebrating', '/plan/lake-day-out?chat=1', '/saved', '/gift', '/near/accra', '/help', '/help/can-i-get-my-money-back-if-i-cancel']
// Which half of the gate this is (#1188, D424): `public` for the site's own pages and what LHCI_EXTRA adds, `trips` for
// LHCI_EXTRA alone (the pages the smoke test's checks leave). Not set, as on your machine: everything
const half = process.env.LHCI_PAGES || 'public'
if (!['public', 'trips'].includes(half)) throw new Error(`LHCI_PAGES is "${half}": public or trips`)
const pages = half === 'trips' ? extra : [...site, ...extra, ...themes]
// Not meant for search engines (noindex): no SEO score asked of them; a surprise's link (/s/<code>, #134) neither;
// nor a booking's own page or the family link on the day (#132), nor a group's album (#133) or its guest of honour's invite (/m/<token>, D258), nor a company's booking link (#585), nor a flat's card (#66), nor a group's hunt (#934) or a booking's way into one (#1336), nor People around (#935), nor the way to a gate (#1307), nor a partner's agreement (#1105)
const noindex = '.*/(plan/[^?]+|saved|g/[a-z0-9]+(/memories)?|s/[a-z0-9]+|m/[\\w-]{22}|booking/[A-Z0-9-]+|live/[\\w-]+|c/[\\w-]+|in/[A-Z0-9]+|hunt/[\\w.-]+|sign/[\\w.-]+|around/[A-Z0-9-]+(/chat/[0-9a-f-]+)?|at/[a-z0-9-]+(/[a-z0-9-]+)?)(\\?.*)?$'

module.exports = {
  ci: {
    collect: {
      url: pages.map(p => base + p),
      numberOfRuns: 3,
      settings: {
        chromeFlags: '--headless=new --no-sandbox',
        // An album's page shows photos only with its cookie (#133, D241): the memories check's kept album, as a member sees it.
        // The cookie names one album's key; every other page ignores it
        ...(process.env.ALBUM_KEY ? { extraHeaders: JSON.stringify({ Cookie: `senchi_album=${process.env.ALBUM_KEY.trim()}` }) } : {}),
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
            'categories:accessibility': ['error', { minScore: 0.95, aggregationMethod: 'median' }],
            'categories:performance': ['error', { minScore: 0.9, aggregationMethod: 'median' }],
            'categories:best-practices': ['warn', { minScore: 0.9 }]
          }
        },
        {
          matchingUrlPattern: `^(?!${noindex}).*$`,
          assertions: { 'categories:seo': ['error', { minScore: 1, aggregationMethod: 'median' }] }
        },
        {
          matchingUrlPattern: '.*',
          assertions: {
            'performance-budget-warning': 'off',
            'resource-summary:script:size': ['error', { maxNumericValue: 204800, aggregationMethod: 'median' }],
            'largest-contentful-paint': ['warn', { maxNumericValue: 2500, aggregationMethod: 'median' }],
            'total-blocking-time': ['warn', { maxNumericValue: 300, aggregationMethod: 'median' }],
            'cumulative-layout-shift': ['error', { maxNumericValue: 0.1, aggregationMethod: 'median' }]
          }
        }
      ]
    },
    upload: { target: 'filesystem', outputDir: '.lighthouseci/reports' }
  }
}
