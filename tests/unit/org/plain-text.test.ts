import { describe, expect, it } from 'vitest'
import { businessNameProblem, escapeText, plainNameProblem } from '../../../server/utils/plainText'

// #68: names strangers type end up in our emails
describe('names people type', () => {
  it('takes people\'s and businesses\' names as they are', () => {
    for (const n of ['Ama', 'Josh Owusu-Ansah', 'Kofi O\'Brien Jr.', 'Yaa (Mama) Asantewaa', 'Kwabena Ɔsei']) expect(plainNameProblem(n, 'A name', 2, 80), n).toBeNull()
    for (const n of ['Test Hill Walks', 'Cook & Co.', 'St. Mary\'s Kitchen', 'Volta 82']) expect(businessNameProblem(n), n).toBeNull()
  })
  it('refuses links, markup and new lines', () => {
    for (const n of ['<b>Ama</b>', 'Win http://evil.example', 'www.evil.example', 'evil.com prizes', 'Ama\nBcc: x']) expect(plainNameProblem(n, 'A name', 2, 80), n).toMatch(/link/)
  })
  it('keeps 82Brands\' name, however it is written', () => {
    for (const n of ['82Brands', '82 brands', '82-Brand Ghana', 'The 82.Brands Team']) expect(businessNameProblem(n), n).toBe('That name is taken. Choose another.')
  })
  it('escapes what HTML we write ourselves', () => expect(escapeText('<a href="x">&')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;'))
})
