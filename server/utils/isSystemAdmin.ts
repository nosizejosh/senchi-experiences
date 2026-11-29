/**
 * Platform administrator check (82Brands staff). The platform role is
 * 'sys-admin' only (D17, tightened in D24). Tenant admins are a different
 * thing: member.role 'owner' | 'admin' | 'member' within an organisation,
 * checked with requirePermission().
 */
export function isSystemAdmin(role: string | null | undefined): boolean {
  return role === 'sys-admin'
}
