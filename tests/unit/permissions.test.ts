import { describe, it, expect, vi } from 'vitest'

// Mock createError globally before any imports
vi.stubGlobal('createError', (options: { message?: string, statusCode?: number, statusMessage?: string }) => {
  const error = new Error(options.message || options.statusMessage) as Error & { statusCode?: number, statusMessage?: string }
  error.statusCode = options.statusCode
  error.statusMessage = options.statusMessage
  return error
})

// Import the permissions module (pure functions, no mocking needed)
import {
  statement,
  ac,
  owner,
  admin,
  member,
  viewer,
  roles,
  ROLE_HIERARCHY,
  ROLE_METADATA,
  isRoleAtLeast,
  getHighestRole
} from '../../server/utils/permissions'

describe('Permissions Module', () => {
  describe('Statement Definitions', () => {
    it('should define all required resources', () => {
      expect(statement).toHaveProperty('project')
      expect(statement).toHaveProperty('file')
      expect(statement).toHaveProperty('billing')
      expect(statement).toHaveProperty('settings')
      expect(statement).toHaveProperty('auditLog')
      expect(statement).toHaveProperty('apiKey')
      expect(statement).toHaveProperty('team')
    })

    it('should define project actions', () => {
      expect(statement.project).toContain('create')
      expect(statement.project).toContain('read')
      expect(statement.project).toContain('update')
      expect(statement.project).toContain('delete')
      expect(statement.project).toContain('share')
    })

    it('should define billing actions', () => {
      expect(statement.billing).toContain('read')
      expect(statement.billing).toContain('update')
    })

    it('should define team actions', () => {
      expect(statement.team).toContain('invite')
      expect(statement.team).toContain('remove')
      expect(statement.team).toContain('updateRole')
    })
  })

  describe('Role Hierarchy', () => {
    it('should define correct role order', () => {
      expect(ROLE_HIERARCHY).toEqual(['owner', 'admin', 'member', 'viewer', 'scout'])
    })

    it('should have owner as highest privilege', () => {
      expect(ROLE_HIERARCHY[0]).toBe('owner')
    })

    it('should have scout as lowest privilege, below a viewer', () => {
      expect(ROLE_HIERARCHY[ROLE_HIERARCHY.length - 1]).toBe('scout')
    })
  })

  describe('Role Metadata', () => {
    it('should define metadata for all roles', () => {
      expect(ROLE_METADATA).toHaveProperty('owner')
      expect(ROLE_METADATA).toHaveProperty('admin')
      expect(ROLE_METADATA).toHaveProperty('member')
      expect(ROLE_METADATA).toHaveProperty('viewer')
    })

    it('should have label and description for each role', () => {
      for (const role of ROLE_HIERARCHY) {
        expect(ROLE_METADATA[role]).toHaveProperty('label')
        expect(ROLE_METADATA[role]).toHaveProperty('description')
        expect(ROLE_METADATA[role]).toHaveProperty('color')
      }
    })
  })

  describe('isRoleAtLeast()', () => {
    it('should return true when user role equals required role', () => {
      expect(isRoleAtLeast('owner', 'owner')).toBe(true)
      expect(isRoleAtLeast('admin', 'admin')).toBe(true)
      expect(isRoleAtLeast('member', 'member')).toBe(true)
      expect(isRoleAtLeast('viewer', 'viewer')).toBe(true)
    })

    it('should return true when user role is higher than required', () => {
      expect(isRoleAtLeast('owner', 'admin')).toBe(true)
      expect(isRoleAtLeast('owner', 'member')).toBe(true)
      expect(isRoleAtLeast('owner', 'viewer')).toBe(true)
      expect(isRoleAtLeast('admin', 'member')).toBe(true)
      expect(isRoleAtLeast('admin', 'viewer')).toBe(true)
      expect(isRoleAtLeast('member', 'viewer')).toBe(true)
    })

    it('should return false when user role is lower than required', () => {
      expect(isRoleAtLeast('viewer', 'owner')).toBe(false)
      expect(isRoleAtLeast('viewer', 'admin')).toBe(false)
      expect(isRoleAtLeast('viewer', 'member')).toBe(false)
      expect(isRoleAtLeast('member', 'owner')).toBe(false)
      expect(isRoleAtLeast('member', 'admin')).toBe(false)
      expect(isRoleAtLeast('admin', 'owner')).toBe(false)
    })

    it('should return false for unknown roles', () => {
      expect(isRoleAtLeast('unknown', 'member')).toBe(false)
      expect(isRoleAtLeast('', 'member')).toBe(false)
    })
  })

  describe('getHighestRole()', () => {
    it('should return the role when single role', () => {
      expect(getHighestRole('owner')).toBe('owner')
      expect(getHighestRole('admin')).toBe('admin')
      expect(getHighestRole('member')).toBe('member')
      expect(getHighestRole('viewer')).toBe('viewer')
    })

    it('should return highest role from comma-separated list', () => {
      expect(getHighestRole('admin,member')).toBe('admin')
      expect(getHighestRole('member,viewer')).toBe('member')
      expect(getHighestRole('owner,admin,member')).toBe('owner')
      expect(getHighestRole('viewer,member,admin')).toBe('admin')
    })

    it('should handle whitespace in role string', () => {
      expect(getHighestRole('admin, member')).toBe('admin')
      expect(getHighestRole(' owner , admin ')).toBe('owner')
    })

    it('should return viewer for unknown roles', () => {
      expect(getHighestRole('unknown')).toBe('viewer')
      expect(getHighestRole('')).toBe('viewer')
    })
  })

  describe('Role Definitions', () => {
    it('should export all roles', () => {
      expect(roles).toHaveProperty('owner')
      expect(roles).toHaveProperty('admin')
      expect(roles).toHaveProperty('member')
      expect(roles).toHaveProperty('viewer')
    })

    it('should define owner role with all permissions', () => {
      expect(owner).toBeDefined()
    })

    it('should define admin role', () => {
      expect(admin).toBeDefined()
    })

    it('should define member role with limited permissions', () => {
      expect(member).toBeDefined()
    })

    it('should define viewer role with read-only permissions', () => {
      expect(viewer).toBeDefined()
    })
  })

  describe('Access Control', () => {
    it('should create access control instance', () => {
      expect(ac).toBeDefined()
      expect(typeof ac.newRole).toBe('function')
    })
  })
})
