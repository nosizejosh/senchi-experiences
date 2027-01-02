import { Buffer } from 'node:buffer'
import { randomBytes } from 'node:crypto'
import { sniffFileType } from '../../../files/shared/utils/orgFiles'
import { AI_DESKS, AI_TOOLS, aiCallProblem, isAiTool, type AiDeskId, type AiRefusal, type AiToolName } from '../../shared/utils/aiDesks'
import { scrubContact } from '../../shared/utils/concierge'
import { DESK_PROMPTS, type DeskPromptId } from '../prompts/index'
import { outsideContentV1 } from '../prompts/outside-content.v1'
import { outsidePhotoV1 } from '../prompts/outside-photo.v1'
import type { PromptContext } from '../prompts/types'
import { MODEL_PHOTO_TYPES, runTurn, THINKING_ROOM, type ModelCall, type ModelMessage, type ModelPhoto, type ModelTool, type TurnResult } from './conciergeModels'

/**
 * One piece of a desk's work, checked and run (#1093, D435): the part of the
 * gateway that needs no database, so the test sets (`tests/ai/`) run exactly
 * what the site runs. The switch, the cap, the counters and the trace are the
 * gateway's (`aiGateway.ts`), which is the only thing on the site that calls
 * this.
 */
export interface DeskWork {
  desk: AiDeskId
  prompt: DeskPromptId
  context: PromptContext
  /** What the desk is asked, without contact details, and what was said before */
  history: ModelMessage[]
  /** The tools for this work: each must be on the desk's list */
  tools: ModelTool[]
  exec: (name: string, args: Record<string, unknown>) => Promise<string>
  /** Words written by someone other than whoever is asking (a page, a message, a partner's text), and any photo. Never put them in `history` (D437, D488) */
  outside?: OutsideContent[]
}
/** `what` it is, in our own words: "a partner's pack", "a licence, photographed by a scout" */
export type OutsideContent = { what: string, text: string, photo?: undefined } | { what: string, photo: ModelPhoto, text?: undefined }
export interface DeskLimits {
  modelCalls: number
  maxOutputTokens: number
  timeoutSeconds: number
  /** How many photos one piece of work may carry, and how large each may be. None when missing (#1264) */
  photos?: PhotoLimits
}
export interface PhotoLimits { most: number, megabytes: number }
export interface DeskProblem { why: AiRefusal, tool?: AiToolName }

/** What the gateway refuses before the model is asked, whatever the switch and the cap say */
export const deskProblem = (w: DeskWork): DeskProblem | null =>
  aiCallProblem({
    desk: w.desk, promptDesk: DESK_PROMPTS[w.prompt].desk, tools: w.tools.map(t => t.name), outside: !!w.outside?.length,
    photos: photosOf(w).length, photoInQuestion: w.history.some(m => m.role === 'user' && !!m.shown)
  })

const photosOf = (w: Pick<DeskWork, 'outside'>) => (w.outside ?? []).flatMap(c => c.photo ? [c.photo] : [])

/** A photo's bytes as a desk is shown them; null when they aren't a photo a model takes. The bytes say what it is, never a name */
export function photoToShow(bytes: Uint8Array): ModelPhoto | null {
  const type = photoType(bytes)
  return type && { type, data: Buffer.from(bytes).toString('base64') }
}
const photoType = (bytes: Uint8Array) => { const t = sniffFileType(bytes); return MODEL_PHOTO_TYPES.find(x => x === t) ?? null }

/** What is wrong with the photos a call carries, against what the desk's settings allow: said before the model is asked, whatever was already sent this month (#1264) */
export function photoProblem(w: Pick<DeskWork, 'outside'>, limits: PhotoLimits | undefined): DeskProblem | null {
  const photos = photosOf(w)
  if (!photos.length) return null
  if (!limits) return { why: 'photos_off' }
  if (photos.length > limits.most) return { why: 'photo_limits' }
  for (const p of photos) {
    const bytes = Buffer.from(p.data, 'base64')
    if (bytes.length > limits.megabytes * 1024 * 1024) return { why: 'photo_limits' }
    if (photoType(bytes) !== p.type) return { why: 'not_a_photo' }
  }
  return null
}

/**
 * Someone else's words as the model gets them (#1116, D437): between marks
 * with a number made for this call, so the text can't close them and carry on
 * as if it were us; anything in it shaped like a mark is broken; phone
 * numbers, emails and codes are taken out (D239).
 */
export function markOutside(c: { what: string, text: string }, mark = newMark()): string {
  const [open, close] = marks(c.what, mark)
  return `${open}\n${scrubContact(c.text).text.replace(/outside-content/gi, 'outside content')}\n${close}`
}
const newMark = () => randomBytes(6).toString('hex')
const marks = (what: string, mark: string) => [`<outside-content mark="${mark}" what="${what.replace(/["<>\n]/g, ' ').slice(0, 80)}">`, `</outside-content mark="${mark}">`] as const

/** The question, after everything it is about: each photo between marks of its own, then the words. Nothing can be taken out of a photo, so which desk may be shown one is code (D488) */
function withOutside(history: ModelMessage[], outside: OutsideContent[]): ModelMessage[] {
  const last = history.at(-1)
  if (last?.role !== 'user') throw new Error('Someone else\'s words need a question about them')
  const shown = outside.flatMap((c) => { const [open, close] = marks(c.what, newMark()); return c.photo ? [open, c.photo, close] : [] })
  return [...history.slice(0, -1), { role: 'user', text: [...outside.flatMap(c => c.photo ? [] : [markOutside(c)]), last.text].join('\n\n'), ...(shown.length ? { shown } : {}) }]
}
/** A conversation as it is handed back: without its photos, so nothing that keeps or logs one keeps a picture with it */
const withoutPhotos = (messages: ModelMessage[]) => messages.map((m): ModelMessage => m.role === 'user' && m.shown ? { role: 'user', text: m.text } : m)

/** Runs work that `deskProblem()` let through. A tool the model asks for that it wasn't given never runs: the model is told, and `onRefused` hears */
export async function runDeskWork(w: DeskWork, o: { call: ModelCall, model: string, limits: DeskLimits, onRefused?: (p: DeskProblem) => Promise<void> | void }): Promise<TurnResult> {
  const problem = deskProblem(w) ?? photoProblem(w, o.limits.photos)
  if (problem) throw new Error(`refused: ${problem.why}`)
  const given = new Set(w.tools.map(t => t.name))
  const reads = !!w.outside?.length || w.tools.some(t => isAiTool(t.name) && AI_TOOLS[t.name].outside)
  const own = DESK_PROMPTS[w.prompt].text(w.context)
  const r = await runTurn({
    call: o.call,
    model: o.model,
    system: [own, ...(reads ? [outsideContentV1] : []), ...(photosOf(w).length ? [outsidePhotoV1] : [])].join('\n\n'),
    tools: w.tools,
    history: w.outside?.length ? withOutside(w.history, w.outside) : w.history,
    maxCalls: o.limits.modelCalls,
    maxOutputTokens: o.limits.maxOutputTokens,
    // To think with, on top of what it may write: every desk (#1280, #1282)
    thinkingRoom: THINKING_ROOM,
    exec: async (name, args) => {
      if (given.has(name)) {
        const out = await w.exec(name, args)
        return isAiTool(name) && AI_TOOLS[name].outside ? markOutside({ what: AI_TOOLS[name].does, text: out }) : out
      }
      // The model can write any name, a person's too: only one of ours is passed on
      await o.onRefused?.({ why: 'not_its_tool', ...(isAiTool(name) ? { tool: name } : {}) })
      return JSON.stringify({ refused: `There is no tool called ${name}.` })
    },
    signal: AbortSignal.timeout(o.limits.timeoutSeconds * 1000)
  })
  return { ...r, messages: withoutPhotos(r.messages) }
}

/** The desk's tools and levels, for System → AI desks */
export const deskToolList = (desk: AiDeskId) => Object.entries(AI_DESKS[desk].tools).map(([name, level]) => ({ name: name as AiToolName, level: level! }))
