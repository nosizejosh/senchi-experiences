import { releasesFor } from '../lib/releases'

/**
 * GET /api/whats-new (#333, D93): the release notes from docs/releases.md
 * that the caller may read (the same readers as the manual, D92), newest
 * first, with Unreleased (what's on the test site now) on top. Signed out: 401.
 */
export default defineEventHandler(async (event) => {
  const readers = await manualReaders(event)
  const { releases } = await loadManual()
  return { releases: releasesFor(releases, readers) }
})
