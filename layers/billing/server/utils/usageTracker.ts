/**
 * Usage Tracker - Tracks resource usage for plan limit enforcement
 * 
 * This module provides functions to track and retrieve usage metrics
 * for organizations, used by requirePlanLimit middleware.
 * 
 * @example
 * ```ts
 * const usage = await getOrgUsage(event)
 * // { projects: 5, members: 3, storage: 1024000 }
 * ```
 */

import type { H3Event } from 'h3'
import { eq, count } from 'drizzle-orm'
import { getAuthSession } from '#layers/billing/../../server/utils/auth'
import { useDB } from '#layers/billing/../../server/utils/db'
import { member } from '#layers/billing/../../server/database/schema'

export interface OrgUsage {
  projects: number
  members: number
  storage: number // in bytes
}

export interface UsageWithLimits {
  projects: { current: number; max: number; percentage: number }
  members: { current: number; max: number; percentage: number }
  storage: { current: number; max: number; percentage: number }
}

/**
 * Get the current resource usage for the active organization
 */
export async function getOrgUsage(event: H3Event): Promise<OrgUsage | null> {
  const session = await getAuthSession(event)
  
  if (!session?.user) {
    return null
  }

  const activeOrgId = (session.session as { activeOrganizationId?: string })?.activeOrganizationId

  if (!activeOrgId) {
    return null
  }

  const db = await useDB()

  // Get member count
  const memberResult = await db
    .select({ count: count() })
    .from(member)
    .where(eq(member.organizationId, activeOrgId))

  const memberCount = memberResult[0]?.count || 0

  // Get project count (if project table exists)
  // For now, return 0 - implement when project table is added
  let projectCount = 0
  try {
    // Uncomment when project table exists:
    // const projectResult = await db
    //   .select({ count: count() })
    //   .from(project)
    //   .where(eq(project.organizationId, activeOrgId))
    // projectCount = projectResult[0]?.count || 0
  } catch {
    // Project table doesn't exist yet
  }

  // Get storage usage (if file table exists with size tracking)
  // For now, return 0 - implement when file storage is added
  let storageUsage = 0
  try {
    // Uncomment when file table has size column:
    // const storageResult = await db
    //   .select({ total: sql<number>`COALESCE(SUM(size), 0)` })
    //   .from(file)
    //   .where(eq(file.organizationId, activeOrgId))
    // storageUsage = storageResult[0]?.total || 0
  } catch {
    // File table doesn't exist or doesn't have size column
  }

  return {
    projects: projectCount,
    members: memberCount,
    storage: storageUsage
  }
}

/**
 * Get usage with limits and percentages for UI display
 */
export async function getOrgUsageWithLimits(event: H3Event): Promise<UsageWithLimits | null> {
  const { getOrgLimits } = await import('./requirePlanLimit')
  
  const usage = await getOrgUsage(event)
  if (!usage) return null

  const limits = await getOrgLimits(event)

  const calculatePercentage = (current: number, max: number): number => {
    if (max === -1) return 0 // Unlimited
    if (max === 0) return 100
    return Math.min(100, Math.round((current / max) * 100))
  }

  return {
    projects: {
      current: usage.projects,
      max: limits.maxProjects.max,
      percentage: calculatePercentage(usage.projects, limits.maxProjects.max)
    },
    members: {
      current: usage.members,
      max: limits.maxUsers.max,
      percentage: calculatePercentage(usage.members, limits.maxUsers.max)
    },
    storage: {
      current: usage.storage,
      max: limits.maxStorage.max * 1024 * 1024, // Convert MB to bytes
      percentage: calculatePercentage(usage.storage, limits.maxStorage.max * 1024 * 1024)
    }
  }
}

/**
 * Check if organization is approaching any limits (>80%)
 */
export async function getApproachingLimits(event: H3Event): Promise<string[]> {
  const usageWithLimits = await getOrgUsageWithLimits(event)
  if (!usageWithLimits) return []

  const approaching: string[] = []
  const threshold = 80

  if (usageWithLimits.projects.percentage >= threshold && usageWithLimits.projects.max !== -1) {
    approaching.push('projects')
  }
  if (usageWithLimits.members.percentage >= threshold && usageWithLimits.members.max !== -1) {
    approaching.push('members')
  }
  if (usageWithLimits.storage.percentage >= threshold && usageWithLimits.storage.max !== -1) {
    approaching.push('storage')
  }

  return approaching
}

/**
 * Format storage size for display
 */
export function formatStorageSize(bytes: number): string {
  if (bytes === 0) return '0 B'
  if (bytes === -1) return 'Unlimited'
  
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.floor(Math.log(bytes) / Math.log(1024))
  const size = bytes / Math.pow(1024, i)
  
  return `${size.toFixed(i > 0 ? 1 : 0)} ${units[i]}`
}
