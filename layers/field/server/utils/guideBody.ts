import { z } from '../../../shared/app/utils/zod'

/** Words for guests as the routes take them; the rules are checkGuideWords(). Lengths here only stop a body no form could send */
const words = z.string().max(5000)
export const guideWords = z.object({
  title: words, lead: words, story: words, howLong: words.nullable(), photoId: z.uuid().nullable(), photoAlt: words.nullable(),
  /** The words this was changed from; null when there were none */
  seal: z.string().max(40).nullable(),
  /** Said on a page guests can read, where saving shows at once */
  confirm: z.literal(true).optional()
}).strict()
