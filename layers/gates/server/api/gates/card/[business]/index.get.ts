import { answerGateCard } from '../../../../utils/gateCard'

/** GET /api/gates/card/:business — the picture a chat app shows with the link (#1307, design D): the road and the photo in one. Public while the link is */
export default defineEventHandler(event => answerGateCard(event))
