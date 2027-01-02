/**
 * Small modules that guest pages share, kept together in four files by
 * `nuxt.config.ts` (#827, #1081). Without this each is a request of its own:
 * about 350 bytes of headers, and under a kilobyte it isn't even sent
 * compressed. The planner asked for 47 files, 30 of them like that.
 *
 * - `guest`: what every guest page, or nearly every one, downloads, and a few
 *   of some hundred bytes that light pages want one of;
 * - `place`: how far and which way: Home, both doors, a product, a gate;
 * - `days`: which days, for whom and on what terms: the Stays door, a product,
 *   the guide, the planner, a booking;
 * - `plan`: laying out a day: `PLAN_PAGES` alone.
 *
 * A page downloads the whole file for any line of it. Look at every page that
 * imports a module, not only the heavy one: with the dock's height and a date
 * sum in `plan`, ten light pages grew by 11 to 17 KB (#1081). `quote.ts` is in
 * none for that reason. Scripts only: a component would take its styles along
 * (#252). docs/code/30-quality-gates.md says how to see it.
 */
export const GUEST_GROUPS = {
  guest: [
    /\/layers\/themes\/shared\/utils\/(appManifest|motion|occasions|occasionAddress|contact|storefront|themeSkin|startDay|keepOnPhone|wording)\.ts$/,
    /\/layers\/themes\/app\/composables\/(useAppInstall|useDockSpace|useGuestPrefs|useGuestToast|useHostBrand|usePageManifest|useThemeSkin)\.ts$/,
    /\/layers\/catalogue\/shared\/utils\/(savedLists|aiTraffic|intlFormat|money|fx|photos|places|plannerDefaults|stayDates|stayRates)\.ts$/,
    /\/layers\/catalogue\/app\/composables\/(useSaved|useSaveSheet|useApproxPrice|usePlannerRules)\.ts$/,
    /\/layers\/booking\/(shared\/utils\/(attribution|cameFrom|companyLink)|app\/composables\/useCameFrom)\.ts$/,
    /\/layers\/groups\/(shared\/utils\/groupPlan|app\/composables\/useGroup)\.ts$/,
    /\/node_modules\/(ohash|cookie-es|fnv1a-64|object-identity)\//,
    /\/node_modules\/nuxt\/dist\/(app\/composables\/(asyncData|cookie|fetch|ready|server-prefetch|url)|app\/(compat\/idle-callback|components\/client-only|diagnostics\/data|utils\/(debounce-tick|hash))|components\/runtime\/lazy-hydrated-component)\.js$/
  ],
  place: [
    /\/layers\/catalogue\/shared\/utils\/(maps|nearYou|tripPlace)\.ts$/,
    /\/layers\/catalogue\/app\/composables\/(useDirections|useTrip)\.ts$/
  ],
  days: [
    /\/layers\/catalogue\/shared\/utils\/(cancellation|stayWho)\.ts$/,
    /\/layers\/booking\/(shared\/utils\/(bookingRules|hostBookingRules|partnerAnswerRules)|app\/composables\/(useBookableDays|useBookingWords))\.ts$/
  ],
  plan: [
    /\/layers\/catalogue\/shared\/utils\/(dayLayout|deck|midSentence|ownDay|pickup|planChange|taxIncluded|tripShare)\.ts$/,
    /\/layers\/catalogue\/app\/composables\/(useCompanyPrices|usePlanStore)\.ts$/,
    /\/layers\/themes\/app\/composables\/usePocket\.ts$/
  ]
} as const satisfies Record<string, RegExp[]>

/** The pages that may download `plan`, the largest: the planner, its ideas, a booking and a shared trip. `/plan` only sends people on, from the server */
const PLAN_PAGES = /\/layers\/(?:catalogue\/app\/pages\/plan\/|booking\/app\/pages\/(?:booking|t)\/)/

/** Which file a module goes in; null for the bundler to decide */
export const guestGroup = (id: string): keyof typeof GUEST_GROUPS | null => {
  const path = id.replace(/\\/g, '/').split('?')[0]!
  for (const [name, modules] of Object.entries(GUEST_GROUPS)) if (modules.some(m => m.test(path))) return name as keyof typeof GUEST_GROUPS
  return null
}

type Built = Record<string, { type: string, fileName: string, isEntry?: boolean, name?: string, moduleIds?: string[], imports?: string[] }>
/** What the bundler calls a group's file: not the bare word, which a page's own file can have (`/plan`) */
export const groupFile = (group: string) => `shared-${group}`
const unix = (id: string) => id.replace(/\\/g, '/').split('?')[0]!

/** What is wrong with the files as they came out, in words; empty when they are right. The bundler puts what a module imports in its file too, listed or not */
export function groupProblems(bundle: Built): string[] {
  const chunks = new Map(Object.values(bundle).filter(f => f.type === 'chunk').map(f => [f.fileName, f]))
  const shared = [...chunks.values()].filter(f => Object.keys(GUEST_GROUPS).some(g => f.name === groupFile(g)))
  const out = Object.keys(GUEST_GROUPS).filter(g => !shared.some(f => f.name === groupFile(g))).map(g => `no file came out for \`${g}\``)
  for (const f of shared) for (const id of f.moduleIds ?? []) if (unix(id).endsWith('.vue')) out.push(`\`${f.name}\` has a component, whose styles come along: ${unix(id)}`)
  for (const f of chunks.values()) {
    const page = f.moduleIds?.map(unix).find(id => /\/app\/pages\/.+\.vue$/.test(id) && !isStaffPage(id))
    if (!page || PLAN_PAGES.test(page)) continue
    const all = new Set([f.fileName])
    for (const x of all) for (const i of chunks.get(x)?.imports ?? []) all.add(i)
    if ([...all].some(x => chunks.get(x)?.name === groupFile('plan'))) out.push(`${page} downloads all of \`plan\`: what it wants from there goes in another file`)
  }
  return out
}

/**
 * The list of pages is in the first script of every page, and Vite writes
 * beside each page the scripts to fetch along with it. Most pages are the back
 * office's, so a guest downloaded about 3 KB naming files they can never open
 * (#1081, D547). Left out there, for `/admin` pages only: staff moving between
 * them fetch a page's file, then its pieces. Stylesheets stay (Vite keeps them
 * apart). So do the lists of every other page (sign-in, the lab, the host app,
 * scout mode), and every list inside the back office's own files.
 */
export function staffPreloads() {
  let entry = ''
  const staff = new Set<string>()
  return {
    resolveDependencies: (file: string, deps: string[], { hostId }: { hostId: string }) => hostId === entry && staff.has(file) ? [] : deps,
    plugin: {
      name: 'guest-files',
      apply: 'build' as const,
      applyToEnvironment: (env: { name: string }) => env.name === 'client',
      generateBundle: {
        order: 'pre' as const,
        handler(_: unknown, bundle: Built) {
          for (const f of Object.values(bundle)) {
            if (f.type !== 'chunk') continue
            if (f.isEntry && f.name === 'entry') entry = f.fileName
            if (f.moduleIds?.some(isStaffPage)) staff.add(f.fileName)
          }
          // Renamed by an update, the list would quietly come back
          const wrong = [...!entry || staff.size < 50 ? [`found ${staff.size} back-office pages and ${entry ? 'the' : 'no'} entry; the bundle's shape changed`] : [], ...groupProblems(bundle)]
          if (wrong.length) throw new Error(`guest-chunk.ts: ${wrong.join('\n  ')}`)
        }
      }
    }
  }
}
export const isStaffPage = (id: string) => /\/app\/pages\/admin\//.test(unix(id))
