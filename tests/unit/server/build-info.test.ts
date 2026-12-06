// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { buildInfo } from '../../../server/utils/buildInfo'
import pkg from '../../../package.json'

// #278: testers record the build they tested (D64).
describe('buildInfo', () => {
  it('gives the package version and Railway\'s short commit', () => {
    expect(buildInfo({ RAILWAY_GIT_COMMIT_SHA: '2038182ABCDEF0123456789abcdef0123456789a' }))
      .toEqual({ version: pkg.version, commit: '2038182' })
  })
  it('falls back to the CI commit, then to unknown', () => {
    expect(buildInfo({ GITHUB_SHA: 'abcdef1234567' }).commit).toBe('abcdef1')
    expect(buildInfo({}).commit).toBe('unknown')
  })
  it('never echoes a value that is not a commit hash', () => {
    expect(buildInfo({ RAILWAY_GIT_COMMIT_SHA: '<script>' }).commit).toBe('unknown')
  })
})
