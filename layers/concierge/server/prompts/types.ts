import type { AiDeskId } from '../../shared/utils/aiDesks'

/** What a desk's instructions are written with: nothing about a person or a booking */
export interface PromptContext {
  /** The site's name for guests */
  siteName: string
  /** Today in Ghana, YYYY-MM-DD */
  today: string
}

/**
 * One version of a desk's instructions, in its own file (#1093, D435).
 * Once merged a version is never edited: a change is a new file with the next
 * number, so what a call was told can always be read back from its trace.
 * `tests/ai/prompt-versions.test.ts` holds each version's fingerprint.
 */
export interface DeskPrompt {
  /** <desk>.<what for> */
  id: string
  version: number
  desk: AiDeskId
  /** The work in a few words: the title of the task when the desk can't do it */
  job: string
  text: (ctx: PromptContext) => string
}
