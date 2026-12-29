/**
 * The two ways into a shared plan, as an organiser reads them before choosing
 * (#1130, D428; Josh's condition: both explained, always, never a bare switch).
 * One place, so the start sheet and the change sheet say the same.
 */
export type JoinBy = 'link' | 'ask'
export const JOIN_WAYS: Array<{ value: JoinBy, title: string, words: string }> = [
  { value: 'link', title: 'Anyone with the link', words: 'For a group chat. Whoever has the link reads the plan and who\'s in, and joins with a code to their phone. Nobody waits for you.' },
  { value: 'ask', title: 'Ask to join', words: 'For a post, or a link that may travel. People see the day and the price, never who\'s in. They ask, and you let each one in or say no.' }
]
