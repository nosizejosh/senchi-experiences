import pkg from '../../package.json'

/**
 * Which build is running (#278, D64): the package version and the short
 * commit Railway deployed. Testers record it with every report.
 */
export function buildInfo(env: Record<string, string | undefined> = process.env) {
  const sha = (env.RAILWAY_GIT_COMMIT_SHA || env.GITHUB_SHA || '').trim()
  return {
    version: pkg.version,
    commit: /^[0-9a-f]{7,40}$/i.test(sha) ? sha.slice(0, 7).toLowerCase() : 'unknown'
  }
}
