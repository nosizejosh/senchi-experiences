/**
 * Example Protected Resource API
 * 
 * Demonstrates how to use the 4-layer permission system:
 * 1. Plan Features - requirePlanFeature()
 * 2. Plan Limits - requirePlanLimit()
 * 3. RBAC - requirePermission()
 * 4. RLS - handled at database level
 * 
 * This is a template for creating protected API routes.
 * DELETE THIS FILE before production - it's just for reference.
 */

import { requirePlanFeature } from '#layers/billing/server/utils/requirePlanFeature'
import { requirePlanLimit } from '#layers/billing/server/utils/requirePlanLimit'
import { requirePermission } from '../../utils/requirePermission'

export default defineEventHandler(async (event) => {
  // Layer 1: Check if plan includes the required feature
  // Throws 403 if feature not available
  await requirePlanFeature(event, 'api_access')
  
  // Layer 2: Check if within plan limits
  // In a real app, you'd get currentProjectCount from the database
  const currentProjectCount = 5 // Example: user has 5 projects
  await requirePlanLimit(event, 'maxProjects', currentProjectCount)
  
  // Layer 3: Check RBAC permissions
  // Throws 403 if user doesn't have permission
  await requirePermission(event, {
    project: ['create']
  })
  
  // Layer 4: RLS is handled automatically by the database
  // When you use createRLSClient(), queries are filtered by org_id
  
  // If we get here, all permission checks passed!
  return {
    success: true,
    message: 'You have permission to create a project',
    layers: {
      planFeature: 'api_access ✓',
      planLimit: 'maxProjects ✓',
      rbac: 'project.create ✓',
      rls: 'Handled at database level'
    }
  }
})
