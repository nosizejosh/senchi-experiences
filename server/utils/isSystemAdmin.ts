/**
 * The starter's admin role is 'sys-admin' (set by server/plugins/bootstrap.ts
 * and the System Maintenance pages). Some starter routes checked for 'admin',
 * which no user ever gets, so they always answered 403. Use this everywhere.
 * 'admin' is still accepted for any older rows. See docs/decisions.md D17.
 */
export function isSystemAdmin(role: string | null | undefined): boolean {
  return role === 'sys-admin' || role === 'admin'
}
