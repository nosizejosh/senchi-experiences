import { z } from '../../../shared/app/utils/zod'
import { MAX_PHOTOS } from '../../../catalogue/shared/utils/photos'

/** Photos chosen from a pack, each with what it shows (#1266). How long the words may be is said in words by `photoChoiceProblem()` */
export const photoChoices = z.array(z.object({ id: z.uuid(), alt: z.string().max(400) }).strict()).max(MAX_PHOTOS)
