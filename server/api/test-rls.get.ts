/**
 * @fileoverview RLS Test Endpoint
 *
 * This endpoint is for testing Row-Level Security functionality.
 * It compares RLS-filtered results with admin results to verify
 * that RLS policies are working correctly.
 *
 * DELETE THIS FILE after testing is complete.
 *
 * @example
 * # While logged out
 * curl http://localhost:3000/api/test-rls
 * # Expected: isAuthenticated: false, rlsFileCount: 0
 *
 * # While logged in (via browser)
 * # Expected: isAuthenticated: true, rlsFileCount shows your files only
 */

import { createRLSClient } from '../utils/db-rls'
import { getAdminDB } from '../utils/db-admin'
import * as schema from '../database/schema'

export default defineEventHandler(async (event) => {
  const rlsClient = await createRLSClient(event)

  // Test 1: Check authentication status
  const authStatus = {
    isAuthenticated: rlsClient.isAuthenticated,
    userId: rlsClient.context?.userId ?? null,
    role: rlsClient.context?.role ?? null,
    email: rlsClient.context?.email ?? null
  }

  // Test 2: Count files with RLS (should only see own files)
  let rlsFileCount = 0
  let rlsError: string | null = null
  try {
    const files = await rlsClient.rls(tx =>
      tx.select().from(schema.file)
    )
    rlsFileCount = files.length
  }
  catch (e) {
    rlsError = e instanceof Error ? e.message : 'Unknown error'
  }

  // Test 3: Count files with Admin (should see all files)
  let adminFileCount = 0
  let adminError: string | null = null
  try {
    const adminDb = getAdminDB()
    const allFiles = await adminDb.select().from(schema.file)
    adminFileCount = allFiles.length
  }
  catch (e) {
    adminError = e instanceof Error ? e.message : 'Unknown error'
  }

  // Test 4: Count users with RLS vs Admin
  let rlsUserCount = 0
  let adminUserCount = 0
  try {
    const users = await rlsClient.rls(tx =>
      tx.select().from(schema.user)
    )
    rlsUserCount = users.length
  }
  catch {
    rlsUserCount = -1
  }

  try {
    const adminDb = getAdminDB()
    const allUsers = await adminDb.select().from(schema.user)
    adminUserCount = allUsers.length
  }
  catch {
    adminUserCount = -1
  }

  // Determine if RLS is working correctly
  const rlsWorking = rlsClient.isAuthenticated
    ? (rlsFileCount <= adminFileCount && rlsUserCount === 1) // Auth user sees only their own
    : (rlsFileCount === 0 && rlsUserCount === 0) // Anon sees nothing

  return {
    timestamp: new Date().toISOString(),
    authStatus,
    tests: {
      files: {
        rlsCount: rlsFileCount,
        adminCount: adminFileCount,
        rlsError,
        adminError
      },
      users: {
        rlsCount: rlsUserCount,
        adminCount: adminUserCount,
        note: 'RLS user should see only themselves (1), anon sees none (0)'
      }
    },
    summary: {
      rlsWorking,
      message: rlsWorking
        ? '✅ RLS is working correctly'
        : '⚠️ RLS may not be configured correctly - check migrations'
    }
  }
})
