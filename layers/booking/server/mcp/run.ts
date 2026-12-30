import { createError } from 'h3'
import { aiCaller } from '../../../catalogue/shared/utils/aiTraffic'
import { countAi } from '../../../catalogue/server/utils/countAi'
import { v1Availability, v1ExperienceBySlug, v1Experiences, v1Stays, v1ThemeBySlug, v1Themes } from '../../../catalogue/server/utils/v1Read'
import { agentBook, agentBookingStatus, agentQuote } from '../utils/agentPath'
import { siteBrand } from '../../../themes/shared/utils/siteBrand'
import { mcpServerInfo, mcpInstructions, mcpTools, searchExperiences } from './tools'
import { bookingWordsNow } from '../utils/bookingWords'
import { mcpErrorLine, type McpServer } from './protocol'

/** Who is calling, as the route knows it: never stored */
export interface McpContext {
  ip: string
  origin: string
  userAgent: string | undefined
  /** A signed-in sys-admin may book before booking opens, as on /api/v1 (D85) */
  isAdmin: () => Promise<boolean>
}

const badArgs = (message: string) => createError({ statusCode: 400, statusMessage: message })
/** The words and the limit both searches take */
function checkSearch(args: Record<string, unknown>) {
  if (args.query !== undefined && (typeof args.query !== 'string' || args.query.length > 100)) throw badArgs('query is words to look for, at most 100 characters.')
  if (args.limit !== undefined && (!Number.isInteger(args.limit) || (args.limit as number) < 1 || (args.limit as number) > 50)) throw badArgs('limit is a whole number from 1 to 50.')
}

/**
 * What each tool does (#120, D152): the same functions the /api/v1 routes
 * call (`v1Read.ts`, `agentPath.ts`), so the rules, limits and errors are v1's.
 */
async function call(name: string, args: Record<string, unknown>, ctx: McpContext): Promise<unknown> {
  switch (name) {
    case 'list_occasions':
      return { occasions: (await v1Themes(ctx.origin)).themes }
    case 'get_occasion':
      return v1ThemeBySlug(String(args.slug ?? ''), ctx.origin)
    case 'search_experiences': {
      checkSearch(args)
      const { experiences, ...near } = await v1Experiences(args, ctx.origin)
      return { ...near, experiences: searchExperiences(experiences, args) }
    }
    case 'search_stays': {
      checkSearch(args)
      const { stays, ...near } = await v1Stays(args, ctx.origin)
      return { ...near, stays: searchExperiences(stays, args) }
    }
    case 'get_experience':
      return v1ExperienceBySlug(String(args.slug ?? ''), ctx.origin)
    case 'check_availability':
      return v1Availability(args)
    case 'build_quote':
      return agentQuote(args, ctx.ip, ctx.origin)
    case 'hold_and_get_payment_link': {
      const { idempotencyKey, ...raw } = args
      const r = await agentBook({ raw, key: typeof idempotencyKey === 'string' ? idempotencyKey : '', ip: ctx.ip, admin: await ctx.isAdmin(), keyName: 'idempotencyKey (8 to 100 characters)' }, ctx.origin)
      // A tool has no 200 or 201, and a day the host prices holds nothing: say both plainly
      return { ...r.booking, held: r.booking.status === 'awaiting_payment', retried: !r.created }
    }
    case 'get_booking_status':
      return agentBookingStatus(args.code, args.token, ctx.origin)
    default:
      throw createError({ statusCode: 404, statusMessage: 'Unknown tool' })
  }
}

let built: { key: string, tools: ReturnType<typeof mcpTools>, instructions: string } | null = null

/** The server the route serves: its tools built once per process, again when System → Bookings changes a number they say (#657) */
export async function senchiMcp(): Promise<McpServer<McpContext>> {
  const w = await bookingWordsNow()
  const key = JSON.stringify(w)
  if (built?.key !== key) built = { key, tools: mcpTools(w), instructions: mcpInstructions(siteBrand(), w) }
  return {
    info: mcpServerInfo(siteBrand()),
    instructions: built.instructions,
    tools: built.tools,
    call,
    // One a tool call, under the assistant its user agent names, like /api/v1's calls (#413, D113); the call doesn't wait for it
    onToolCall: (_name, ctx) => void countAi('mcp', aiCaller(ctx.userAgent)),
    // The tool's name and the error's first line only: never arguments, which can carry a person's contact
    onError: (name, e) => console.error(mcpErrorLine(name, e))
  }
}
