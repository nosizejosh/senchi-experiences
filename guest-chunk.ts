/**
 * Small modules that guest pages share, kept together in three files by
 * `nuxt.config.ts` (#827, #1081). Without this each is a request of its own:
 * about 350 bytes of headers, and under a kilobyte it isn't even sent
 * compressed. The planner asked for 47 files, 30 of them like that.
 *
 * - `guest`: what every guest page, or nearly every one, downloads (home, both
 *   doors, a stay, the planner, an occasion, Saved, gift cards, Help, a booking);
 * - `trip`: days, places, group and terms: Home, the Stays door, a stay, the
 *   planner and a booking;
 * - `plan`: laying out a day: the planner, its ideas and a booking.
 *
 * A page downloads the whole file for any line of it, so a module goes where
 * most pages that load the file use it. Scripts only: a component would take
 * its styles along (#252). docs/code/30-quality-gates.md says how to see it.
 */
export const GUEST_GROUPS = {
  guest: [
    /\/layers\/themes\/shared\/utils\/(appManifest|motion|occasions|occasionAddress|contact|storefront|themeSkin|startDay|keepOnPhone|wording)\.ts$/,
    /\/layers\/themes\/app\/composables\/(useAppInstall|useGuestPrefs|useGuestToast|useHostBrand|usePageManifest|useThemeSkin)\.ts$/,
    /\/layers\/catalogue\/shared\/utils\/(savedLists|aiTraffic|intlFormat|money|fx|photos|places|plannerDefaults|stayRates)\.ts$/,
    /\/layers\/catalogue\/app\/composables\/(useSaved|useSaveSheet|useApproxPrice|usePlannerRules)\.ts$/,
    /\/layers\/booking\/(shared\/utils\/(attribution|cameFrom)|app\/composables\/useCameFrom)\.ts$/,
    /\/node_modules\/(ohash|cookie-es|fnv1a-64|object-identity)\//,
    /\/node_modules\/nuxt\/dist\/(app\/composables\/(asyncData|cookie|fetch|ready|server-prefetch|url)|app\/(compat\/idle-callback|components\/client-only|diagnostics\/data|utils\/(debounce-tick|hash))|components\/runtime\/lazy-hydrated-component)\.js$/
  ],
  trip: [
    /\/layers\/catalogue\/shared\/utils\/(cancellation|maps|nearYou|stayDates|stayWho|tripPlace)\.ts$/,
    /\/layers\/catalogue\/app\/composables\/(useDirections|useTrip)\.ts$/,
    /\/layers\/booking\/(shared\/utils\/(bookingRules|hostBookingRules|partnerAnswerRules)|app\/composables\/(useBookableDays|useBookingWords))\.ts$/,
    /\/layers\/groups\/(shared\/utils\/groupPlan|app\/composables\/useGroup)\.ts$/
  ],
  plan: [
    /\/layers\/catalogue\/shared\/utils\/(dayLayout|deck|midSentence|ownDay|pickup|planChange|quote|taxIncluded|tripShare)\.ts$/,
    /\/layers\/catalogue\/app\/composables\/(useCompanyPrices|usePlanStore)\.ts$/,
    /\/layers\/booking\/shared\/utils\/companyLink\.ts$/,
    /\/layers\/themes\/app\/composables\/(useDockSpace|usePocket)\.ts$/
  ]
} as const satisfies Record<string, RegExp[]>

/** Which file a module goes in; null for the bundler to decide */
export const guestGroup = (id: string): keyof typeof GUEST_GROUPS | null => {
  const path = id.replace(/\\/g, '/').split('?')[0]!
  for (const [name, modules] of Object.entries(GUEST_GROUPS)) if (modules.some(m => m.test(path))) return name as keyof typeof GUEST_GROUPS
  return null
}

/**
 * The list of pages is in the first script of every page, and Vite writes
 * beside each page the files to fetch along with it. Most pages are the back
 * office's, so a guest downloaded 4 KB naming files they can never open
 * (#1081). Left out there, for `/admin` pages only: staff moving between them
 * fetch a page's file, then its pieces. Stylesheets stay (Vite keeps them
 * apart), and so do the lists of the host app and scout mode, which are kept
 * on a phone, and every list inside the back office's own files.
 */
type Built = Record<string, { type: string, fileName: string, isEntry?: boolean, name?: string, moduleIds?: string[] }>
export function staffPreloads() {
  let entry = ''
  const staff = new Set<string>()
  return {
    resolveDependencies: (file: string, deps: string[], { hostId }: { hostId: string }) => hostId === entry && staff.has(file) ? [] : deps,
    plugin: {
      name: 'staff-preloads',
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
          if (!entry || staff.size < 50) throw new Error(`staff-preloads: found ${staff.size} back-office pages and ${entry ? 'the' : 'no'} entry; the bundle's shape changed (guest-chunk.ts)`)
        }
      }
    }
  }
}
export const isStaffPage = (id: string) => /\/app\/pages\/admin\//.test(id.replace(/\\/g, '/').split('?')[0]!)
