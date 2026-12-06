/**
 * GitHub issues for accepted tester failures (#281, D64). REST only, with a
 * fine-grained token for this repository with Issues read and write (#283),
 * read at call time so a new Railway variable needs no release. The token
 * never reaches the browser or a log.
 */
const api = () => (process.env.NUXT_GITHUB_API_URL || 'https://api.github.com').replace(/\/$/, '')
export const githubRepo = () => process.env.NUXT_GITHUB_REPO || 'nosizejosh/senchi-experiences'
export const githubReady = () => !!process.env.NUXT_GITHUB_ISSUES_TOKEN

async function call<T>(method: string, path: string, body: unknown): Promise<T> {
  const token = process.env.NUXT_GITHUB_ISSUES_TOKEN
  if (!token) throw createError({ statusCode: 503, statusMessage: 'GitHub isn\'t connected yet: add NUXT_GITHUB_ISSUES_TOKEN in Railway (#283), or accept with no issue' })
  const res = await fetch(`${api()}/repos/${githubRepo()}${path}`, {
    method,
    headers: { 'authorization': `Bearer ${token}`, 'accept': 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'senchi-test-lab', 'content-type': 'application/json' },
    body: JSON.stringify(body)
  })
  if (!res.ok) throw createError({ statusCode: 502, statusMessage: `GitHub refused it (${res.status}); nothing was saved` })
  return await res.json() as T
}

export const createIssue = (title: string, body: string, labels: string[]) =>
  call<{ number: number, html_url: string }>('POST', '/issues', { title, body, labels })

export const commentOnIssue = (n: number, body: string) =>
  call<{ id: number }>('POST', `/issues/${n}/comments`, { body })
