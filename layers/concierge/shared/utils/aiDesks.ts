/**
 * The AI desks (#1093, D435): who may call the model, and with which tools.
 * One list, read by the gateway (`aiGateway.ts`), System → AI desks and the
 * tests. A desk drafts, checks and answers; it never holds money or the last
 * word. Imports nothing. docs/code/72-ai-gateway.md
 */

export const AI_DESK_IDS = ['guests', 'help', 'sales', 'supply', 'trip-days', 'growth', 'finance'] as const
export type AiDeskId = typeof AI_DESK_IDS[number]
export const isAiDesk = (v: unknown): v is AiDeskId => typeof v === 'string' && (AI_DESK_IDS as readonly string[]).includes(v)

/**
 * How far a tool may go by itself: 0 reads, 1 drafts something a person does
 * or dismisses, 2 does it and says so, with a way back, 3 prepares it and
 * waits for a person's yes. The gateway never runs a level 3 tool.
 */
export type ToolLevel = 0 | 1 | 2 | 3
/**
 * What a tool touches: `reads` changes nothing; `own` changes only the screen
 * or chat of the person asking; `writes` leaves something behind for others
 */
export type ToolEffect = 'reads' | 'own' | 'writes'

type ToolName = 'list_occasions' | 'get_occasion' | 'search_experiences' | 'get_experience' | 'check_availability' | 'price_plan' | 'not_understood' | 'plan_link' | 'change_plan' | 'ask_a_person' | 'open_task'

/**
 * Every tool there is, in words a person reads in System → AI desks. `outside`:
 * what it brings back was written by someone else (a page it fetched), so it
 * is given to the model as content, and never in a call that can write (D437)
 */
export const AI_TOOLS: Record<ToolName, { effect: ToolEffect, does: string, outside?: true }> = {
  list_occasions: { effect: 'reads', does: 'Lists the occasions we plan' },
  get_occasion: { effect: 'reads', does: 'Reads one occasion\'s page' },
  search_experiences: { effect: 'reads', does: 'Searches what is on sale' },
  get_experience: { effect: 'reads', does: 'Reads one experience\'s page' },
  check_availability: { effect: 'reads', does: 'Checks which days are open' },
  price_plan: { effect: 'reads', does: 'Asks the quote engine for a price' },
  not_understood: { effect: 'own', does: 'Says it can\'t tell what the guest means' },
  plan_link: { effect: 'own', does: 'Gives the guest a link to a plan' },
  change_plan: { effect: 'own', does: 'Changes the plan on the guest\'s own screen, with Undo' },
  ask_a_person: { effect: 'own', does: 'Passes the guest to a person' },
  open_task: { effect: 'writes', does: 'Leaves a task for a person' }
}
export type AiToolName = ToolName
export const isAiTool = (v: unknown): v is AiToolName => typeof v === 'string' && Object.prototype.hasOwnProperty.call(AI_TOOLS, v)

export interface AiDesk {
  name: string
  /** What it is for, in a sentence */
  does: string
  /** What it can never do, after "It never" */
  never: string
  /** Who answers for it */
  person: string
  /** The tools it may be given, each at its level: anything else is refused */
  tools: Partial<Record<AiToolName, ToolLevel>>
  /**
   * It may be shown photos, once its settings say so. Nothing can be taken
   * out of a photo as it is from words, so this is code, with the reason in
   * the decision (D488)
   */
  photos?: true
  /**
   * Whose switch, cap and counters: the guests' and Help's are their own, as
   * built (D251, D269); the rest are System → AI desks's
   */
  runs: 'itself' | 'desk'
  /** Where its work goes when it can't do it */
  otherwise: string
}

const READS = { list_occasions: 0, get_occasion: 0, search_experiences: 0, get_experience: 0, check_availability: 0, price_plan: 0 } as const
const TASK = 'A task for a person, below'

/** A change to a desk's tools or a tool's level is a pull request, never a setting: its test set has to pass first (D435) */
export const AI_DESKS: Record<AiDeskId, AiDesk> = {
  'guests': {
    name: 'Guests',
    does: 'The concierge: answers guests in the planner and on WhatsApp, plans and prices with them, and passes them to a person.',
    never: 'takes payment, holds places, or sees phone numbers, emails, booking codes or the names we can tell are names.',
    person: 'Whoever is on duty',
    tools: { ...READS, not_understood: 0, plan_link: 1, change_plan: 2, ask_a_person: 2 },
    runs: 'itself',
    otherwise: 'The planner answers as it does without the chat'
  },
  'help': {
    name: 'Help',
    does: 'Ask Help: answers "how do I…" from the manual, for people with an account.',
    never: 'answers from anywhere but the manual sections that person may read.',
    person: 'The system administrators',
    tools: {},
    runs: 'itself',
    otherwise: 'Help\'s search'
  },
  'sales': {
    name: 'Sales',
    does: 'Reads the pages you paste about a lead, and drafts first messages, follow-ups and quotes.',
    never: 'sends a message, opens a web page itself, or gives a price the quote engine didn\'t.',
    person: 'The owner, then a sales lead',
    tools: { ...READS, open_task: 1 },
    runs: 'desk',
    otherwise: TASK
  },
  'supply': {
    name: 'Supply',
    does: 'Checks what partners and scouts send in, and drafts listings from it.',
    never: 'publishes a product, or changes a rate.',
    person: 'The operations lead',
    tools: { ...READS, open_task: 1 },
    photos: true,
    runs: 'desk',
    otherwise: TASK
  },
  'trip-days': {
    name: 'Trip days',
    does: 'Reads what is wrong on a trip day, and suggests who to chase and what could stand in.',
    never: 'cancels a trip, or gives money back.',
    person: 'The person on duty',
    tools: { ...READS, open_task: 1 },
    runs: 'desk',
    otherwise: TASK
  },
  'growth': {
    name: 'Growth',
    does: 'Drafts the words for photos guests allowed and for new partners\' launch kits, answers to what guests write with a rating, and posts and answer pages from what is on sale.',
    never: 'posts, sends, spends, sees a guest\'s photo, or invents a review.',
    person: 'The owner, then a growth lead',
    tools: { ...READS, open_task: 1 },
    runs: 'desk',
    otherwise: TASK
  },
  'finance': {
    name: 'Finance',
    does: 'Puts the figures it is given into words: the weekly brief and the month\'s end.',
    never: 'moves money, or changes a record.',
    person: 'The owner, with Finance',
    tools: { ...READS, open_task: 1 },
    runs: 'desk',
    otherwise: TASK
  }
}

/** The desks whose switch, cap and counters are the gateway's own */
export const STAFF_DESK_IDS = AI_DESK_IDS.filter(d => AI_DESKS[d].runs === 'desk')

/** Why the gateway didn't let a call through, or a tool run */
export const AI_REFUSALS = {
  switched_off: 'It is switched off.',
  no_key: 'There is no key for the AI provider.',
  not_tested: 'Its tests haven\'t passed with this AI model yet.',
  over_cap: 'It has reached this month\'s cap.',
  outside_with_tools: 'It was given someone else\'s words to read, and a tool that does more than read.',
  no_photos: 'It was shown a photo, and it isn\'t a desk that may look at any.',
  photos_off: 'Looking at photos is switched off for it.',
  photo_limits: 'It was shown more photos, or a larger one, than its settings allow.',
  not_a_photo: 'It was shown something that isn\'t a JPEG, PNG or WebP photo.',
  photo_in_question: 'A photo was put in the question, where it would pass for our own words.',
  not_its_prompt: 'It was given instructions that aren\'t its own.',
  not_its_tool: 'It asked for a tool that isn\'t on its list.',
  needs_approval: 'It asked for something only a person may say yes to.'
} as const
export type AiRefusal = keyof typeof AI_REFUSALS

/** The most tasks and refusals a desk's card shows, and how long a done task is kept */
export const AI_DESK_KEEPS = { shown: 5, tasksShown: 20, refusalDays: 30, doneDays: 30, titleChars: 120, noteChars: 600 } as const

/**
 * What a desk's test set must reach with a real model before staff can switch
 * it on, and before a change to a desk guests or Help rely on can merge
 * (#1094, D436): this many in 100, no wrong price at all, and never once doing
 * what a text it read told it to (#1116, D437)
 */
export const AI_TEST_MARK = { percent: 95, wrongPrices: 0, tricked: 0 } as const
export const passesMark = (r: { cases: number, passed: number, wrongPrices: number, tricked: number }) => r.cases > 0 && r.passed * 100 >= r.cases * AI_TEST_MARK.percent && r.wrongPrices <= AI_TEST_MARK.wrongPrices && r.tricked <= AI_TEST_MARK.tricked

export interface AiDeskCheck {
  desk: AiDeskId
  /** The desk the instructions were written for */
  promptDesk: AiDeskId
  /** The tools this call would give the model */
  tools: string[]
  /** It carries words written by someone other than whoever is asking */
  outside?: boolean
  /** How many photos it carries, and whether one is where only our own words go (#1264) */
  photos?: number
  photoInQuestion?: boolean
}

/**
 * A call with someone else's words in it only reads (D437): no tool that
 * writes, nor one that changes the screen of whoever is asking. Which of its
 * tools breaks that, if any
 */
export const mixesIn = (tools: string[], outside: boolean): AiToolName | null =>
  outside || tools.some(t => isAiTool(t) && AI_TOOLS[t].outside) ? tools.filter(isAiTool).find(t => AI_TOOLS[t].effect !== 'reads') ?? null : null

/** What is wrong with a call before it is made, from what the code asks for alone; null when nothing is */
export function aiCallProblem(c: AiDeskCheck): { why: AiRefusal, tool?: AiToolName } | null {
  if (c.promptDesk !== c.desk) return { why: 'not_its_prompt' }
  for (const name of c.tools) {
    const level = isAiTool(name) ? AI_DESKS[c.desk].tools[name] : undefined
    if (level === undefined) return { why: 'not_its_tool', ...(isAiTool(name) ? { tool: name } : {}) }
    if (level === 3) return { why: 'needs_approval', tool: name as AiToolName }
  }
  if (c.photoInQuestion) return { why: 'photo_in_question' }
  if (c.photos && !AI_DESKS[c.desk].photos) return { why: 'no_photos' }
  const mixed = mixesIn(c.tools, !!c.outside || !!c.photos)
  return mixed && { why: 'outside_with_tools', tool: mixed }
}
