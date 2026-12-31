/**
 * The back-office pages the axe gate checks signed in (#471): every page a host
 * or sys-admin uses. tests/unit/platform/backoffice-pages.test.ts fails a page
 * file under pages/admin that isn't here, in RECORD_PAGES or in SKIPPED.
 */
export const BACKOFFICE_PAGES = [
  '/admin/senchi', '/admin/senchi/bookings', '/admin/senchi/calendar', '/admin/senchi/partner/drivers', '/admin/senchi/catalogue', '/admin/senchi/catalogue?tab=ratings', '/admin/senchi/in-stay', '/admin/senchi/guests', '/admin/senchi/inbox', '/admin/senchi/files',
  '/admin/senchi/payouts', '/admin/senchi/reports', '/admin/senchi/companies', '/admin/senchi/help', '/admin/senchi/help/bookings', '/admin/senchi/whats-new', '/admin/senchi/profile',
  '/admin/senchi/settings', '/admin/senchi/settings/organization', '/admin/senchi/settings/members', '/admin/senchi/settings/security', '/admin/senchi/settings/booking-rules', '/admin/senchi/settings/brand', '/admin/senchi/settings/activity',
  '/admin/82brands/settings/roles', '/admin/82brands/settings/audit-log', '/admin/82brands/settings/organizations',
  '/admin/82brands/system', '/admin/82brands/system/payments', '/admin/82brands/system/organizations', '/admin/82brands/system/users',
  '/admin/82brands/system/access-control', '/admin/82brands/system/activity', '/admin/82brands/system/db-stats', '/admin/82brands/system/ai-traffic', '/admin/82brands/system/suggestions', '/admin/82brands/system/concierge', '/admin/82brands/system/scout-pay', '/admin/82brands/system/agreements', '/admin/82brands/system/ai-desks', '/admin/82brands/system/ops', '/admin/82brands/system/people-around', '/admin/82brands/system/control-room', '/admin/82brands/system/corrective-actions', '/admin/82brands/system/rules', '/admin/82brands/system/costs', '/admin/82brands/system/channel-cost', '/admin/82brands/system/approvals', '/admin/82brands/system/scouts', '/admin/82brands/system/atlas', '/admin/82brands/system/atlas-leads', '/admin/82brands/system/verify', '/admin/82brands/system/starter', '/admin/82brands/system/tips',
  '/admin/82brands/system/themes', '/admin/82brands/system/themes/lake-day-out', '/admin/82brands/system/taxes', '/admin/82brands/system/gift-cards',
  '/admin/82brands/system/split-payment', '/admin/82brands/system/host-payouts', '/admin/82brands/system/weather', '/admin/82brands/system/reminders', '/admin/82brands/system/planner', '/admin/82brands/system/hunts', '/admin/82brands/system/hunts/tickets', '/admin/82brands/system/hunts/sponsors', '/admin/82brands/system/bookings', '/admin/82brands/system/guests', '/admin/82brands/system/test-lab', '/admin/82brands/system/pipeline', '/admin/82brands/system/content-queue', '/admin/82brands/trip-days', '/admin/82brands/trip-days/incidents', '/admin/82brands/trip-days/runbooks', '/admin/82brands/trip-days/field'
]

/** Pages for one record each, found in the database when the gate runs */
export const RECORD_PAGES = ['/admin/[tenant_slug]/bookings/[code]', '/admin/[tenant_slug]/catalogue/products/[id]', '/admin/[tenant_slug]/catalogue/trails/[id]', '/admin/[tenant_slug]/catalogue/partners/[id]', '/admin/[tenant_slug]/companies/[id]']

/**
 * Partner mode (#592): a partner-only organisation's pages, checked signed in as
 * its owner, so they draw in partner colours (data-mode=partner). The gate makes
 * the owner and removes them after.
 */
export const PARTNER_ORG = 'dodi-world'
export const PARTNER_PAGES = [
  `/admin/${PARTNER_ORG}`, `/admin/${PARTNER_ORG}/partner`, `/admin/${PARTNER_ORG}/partner/trips`, `/admin/${PARTNER_ORG}/partner/drivers`, `/admin/${PARTNER_ORG}/partner/gate`, `/admin/${PARTNER_ORG}/partner/experiences`, `/admin/${PARTNER_ORG}/partner/money`, `/admin/${PARTNER_ORG}/partner/photos`, `/admin/${PARTNER_ORG}/partner/trails`,
  `/admin/${PARTNER_ORG}/files`, `/admin/${PARTNER_ORG}/help`, `/admin/${PARTNER_ORG}/settings`, `/admin/${PARTNER_ORG}/settings/members`, `/admin/${PARTNER_ORG}/settings/activity`
]

/** Pages the gate can't reach, with why */
export const SKIPPED = {
  '/admin/[tenant_slug]/trip-days/incidents/[id]': 'needs an incident; scripts/incident-check.mjs runs axe on one at both widths (#1113)',
  '/admin/[tenant_slug]/system/verify/[id]': 'needs a sent pack; scripts/verify-check.mjs runs axe on one at each step, at both widths (#1106)',
  '/admin/[tenant_slug]/system/atlas/[id]': 'needs an entry; scripts/atlas-check.mjs runs axe on one at both widths (#1109)',
  '/admin/[tenant_slug]/system/tips/[id]': 'needs a tip; scripts/tips-check.mjs runs axe on one at both widths (#1110)',
  '/admin/[tenant_slug]/system/pipeline/[id]': 'needs a lead; scripts/pipeline-check.mjs runs axe on one at both widths (#1095)',
  '/admin/[tenant_slug]/system/hunts/[id]': 'needs a hunt; scripts/hunt-flow-check.mjs runs axe on one (#934)',
  '/admin/[tenant_slug]/partner/experiences/[id]': 'needs a listing of the partner\'s own; scripts/creator-check.mjs runs axe on one it makes',
  '/admin/[tenant_slug]/partner/experiences/days/[id]': 'needs a product with days of its own: scripts/partner-photos-days-check.mjs draws it at both widths with axe (#745)',
  '/admin/[tenant_slug]/apply': 'only for a business that signed itself up; scripts/host-signup-check.mjs runs axe on it, on a server with the switch on',
  '/admin': 'only for someone in no organisation; the sys-admin is in two'
}
