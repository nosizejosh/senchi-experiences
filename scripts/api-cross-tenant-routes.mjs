/**
 * The back-office route files scripts/api-cross-tenant.mjs checks with
 * another tenant's ids, and the ones it need not check (#74). The unit test
 * tests/unit/schema/api-cross-tenant-coverage.test.ts fails any route under
 * /api/host, /api/org or /api/partner (#64) that is in neither list.
 */

/** Route files this script tries with another tenant's ids (see the unit test) */
export const COVERED = [
  'host/[slug]/products/index.get.ts',
  'host/[slug]/products/index.post.ts',
  'host/[slug]/products/[id].get.ts',
  'host/[slug]/products/[id].patch.ts',
  'host/[slug]/products/[id]/rules/index.post.ts',
  'host/[slug]/products/[id]/rules/[ruleId].delete.ts',
  'host/[slug]/products/[id]/exceptions/index.post.ts',
  'host/[slug]/products/[id]/exceptions/[exId].delete.ts',
  'host/[slug]/partners/index.get.ts',
  'host/[slug]/partners/index.post.ts',
  'host/[slug]/partners/[id].get.ts',
  'host/[slug]/partners/[id].patch.ts',
  'host/[slug]/partners/[id]/checks/index.post.ts',
  'host/[slug]/partners/[id]/checks/[checkId].delete.ts',
  'host/[slug]/checks.get.ts',
  'host/[slug]/bookings/[code]/lines/[product]/answer.post.ts',
  'host/[slug]/bookings/[code]/lines/[product]/move.post.ts',
  'host/[slug]/bookings/[code]/quote.post.ts',
  'host/[slug]/bookings/[code]/cancel.get.ts',
  'host/[slug]/bookings/[code]/cancel.post.ts',
  'host/[slug]/bookings/[code]/move.get.ts',
  'host/[slug]/bookings/[code]/move.post.ts',
  'host/[slug]/bookings/[code]/messages.post.ts',
  'host/[slug]/bookings/[code]/notes.post.ts',
  'host/[slug]/today.get.ts',
  'host/[slug]/home.get.ts',
  'host/[slug]/assistants.get.ts',
  'host/[slug]/bookings/index.get.ts',
  'host/[slug]/guests/index.get.ts',
  'host/[slug]/bookings/[code]/index.get.ts',
  'host/[slug]/payouts/index.get.ts',
  'partner/[slug]/home.get.ts',
  'partner/[slug]/trips.get.ts',
  'partner/[slug]/money.get.ts',
  'partner/[slug]/statement.get.ts',
  'partner/[slug]/lines/[id]/answer.post.ts',
  'partner/[slug]/lines/[id]/move.post.ts',
  'partner/[slug]/lines/[id]/status.post.ts',
  'partner/[slug]/lines/[id]/contact.get.ts',
  'host/[slug]/payouts/build.post.ts',
  'host/[slug]/payouts/statement.get.ts',
  'host/[slug]/payouts/recipients.post.ts',
  'host/[slug]/payouts/[id]/index.get.ts',
  'host/[slug]/payouts/[id]/paid.post.ts',
  'host/[slug]/payouts/[id]/send.post.ts',
  'host/[slug]/payouts/[id]/otp.post.ts',
  'host/[slug]/payouts/[id]/check.post.ts',
  'host/[slug]/reports/monthly.get.ts',
  'host/[slug]/companies/index.get.ts',
  'host/[slug]/companies/index.post.ts',
  'host/[slug]/companies/[id].get.ts',
  'host/[slug]/companies/[id].put.ts',
  'host/[slug]/companies/[id]/cards/index.post.ts',
  'host/[slug]/companies/[id]/cards/[cardId].put.ts',
  'host/[slug]/bookings/[code]/company.post.ts',
  'host/[slug]/bookings/[code]/invoices.post.ts',
  'host/[slug]/invoices/[number]/index.get.ts',
  'host/[slug]/invoices/[number]/void.post.ts',
  'host/[slug]/invoices/[number]/send.post.ts',
  'host/[slug]/companies/[id]/link.post.ts',
  'host/[slug]/companies/[id]/link.delete.ts',
  'host/[slug]/companies/[id]/credit.put.ts',
  'host/[slug]/bookings/[code]/credit.post.ts',
  'host/[slug]/bookings/[code]/transfers.post.ts',
  'host/[slug]/transfers/[id]/reverse.post.ts',
  'org/profile.get.ts',
  'org/host-request.post.ts',
  'org/members.get.ts',
  'org/current.get.ts',
  'org/invitations.get.ts',
  'org/members/[memberId].patch.ts',
  'org/members/[memberId].delete.ts',
  'org/invitations/[id].delete.ts',
  'org/invitations/[id]/accept.post.ts',
  'org/files/index.get.ts',
  'org/files/index.post.ts',
  'org/files/[id].get.ts',
  'org/files/[id].delete.ts'
]

/**
 * Routes that need no cross-tenant check, and why. Each acts only on the
 * signed-in person's own active organisation after checking their role
 * (checkOrgRole or Better-Auth's hasPermission), or on nothing tenant-owned.
 */

export const EXEMPT = {
  'org/check-slug.get.ts': 'answers whether an address is free; no tenant data',
  'org/check-email.get.ts': 'off (404) unless self sign-up is open (D27); no tenant data',
  'org/roles.get.ts': 'lists role names; no tenant data',
  'org/update.patch.ts': 'own active organisation, owner role checked (checkOrgRole)',
  'org/delete.delete.ts': 'own active organisation, owner role checked (checkOrgRole)',
  'org/transfer.post.ts': 'own active organisation, owner role checked (checkOrgRole)',
  'org/invite.post.ts': 'own active organisation, hasPermission checked',
  'org/invitations/[id].get.ts': 'public by design: shows an invitation to whoever holds its id',
  'org/invitations/[id]/decline.post.ts': 'only the invited email may decline'
}
