/**
 * Names people type that end up in our emails and pages (#68): anyone may
 * sign up once self sign-up is on, so a name can't carry a link or markup.
 */
const LINK_OR_MARKUP = /[<>\r\n]|:\/\/|\bwww\.|\b[a-z0-9-]+\.(com|net|org|io|gh|co|info|biz|xyz|link|site)\b/i

/** Why a name can't be used, or null */
export function plainNameProblem(name: unknown, what: string, min: number, max: number): string | null {
  const n = typeof name === 'string' ? name.trim() : ''
  if (n.length < min || n.length > max) return `${what} is ${min} to ${max} characters.`
  return LINK_OR_MARKUP.test(n) ? `${what} can't have a link or symbols like < in it.` : null
}

/** A business's name: 82Brands' own stays ours, however it's spaced or written */
export function businessNameProblem(name: unknown): string | null {
  const problem = plainNameProblem(name, 'A business name', 2, 100)
  if (problem) return problem
  return /82brand/.test(String(name).toLowerCase().replace(/[^a-z0-9]/g, '')) ? 'That name is taken. Choose another.' : null
}

/** For HTML we write ourselves */
export const escapeText = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
