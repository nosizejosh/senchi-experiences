/**
 * The Roles page shows what the server allows (H7, #338): for every role,
 * resource and action, the matrix says "allowed" exactly when
 * requirePermission() lets a member of that role through.
 */
import { describe, expect, it, vi } from 'vitest'

vi.stubGlobal('createError', (o: { message?: string, statusMessage?: string, statusCode?: number }) => Object.assign(new Error(o.message || o.statusMessage), { statusCode: o.statusCode }))
const mockDb = { select: vi.fn().mockReturnThis(), from: vi.fn().mockReturnThis(), where: vi.fn().mockReturnThis(), limit: vi.fn() }
vi.mock('../../../server/utils/auth', () => ({ getAuthSession: vi.fn(async () => ({ user: { id: 'u1' }, session: { activeOrganizationId: 'o1' } })) }))
vi.mock('../../../server/utils/db', () => ({ useDB: vi.fn(async () => mockDb) }))

import { rolesMatrix } from '../../../server/utils/rolesMatrix'
import { requirePermission } from '../../../server/utils/requirePermission'

describe('Settings → Roles matches requirePermission', () => {
  const matrix = rolesMatrix()

  it('lists the four roles on the team, highest first, and no scout', () => {
    expect(matrix.roles).toEqual(['owner', 'admin', 'member', 'viewer'])
  })

  it('every cell agrees with what the server enforces', async () => {
    const disagreements: string[] = []
    for (const role of matrix.roles) {
      mockDb.limit.mockResolvedValue([{ role }])
      for (const res of matrix.resources) {
        for (const action of res.actions) {
          const shown = (res.permissions[role] ?? []).includes(action)
          const allowed = await requirePermission({} as never, { [res.name]: [action] }).then(() => true, () => false)
          if (shown !== allowed) disagreements.push(`${role} ${res.name}.${action}: page ${shown}, server ${allowed}`)
        }
      }
    }
    expect(disagreements).toEqual([])
  })

  it('the page is not empty: the owner may do something and the viewer may not delete anything', async () => {
    const cells = matrix.resources.flatMap(r => r.actions.map(a => ({ r: r.name, a, owner: r.permissions.owner!.includes(a), viewer: r.permissions.viewer!.includes(a) })))
    expect(cells.some(c => c.owner)).toBe(true)
    expect(cells.filter(c => c.a === 'delete' && c.viewer)).toEqual([])
  })
})
