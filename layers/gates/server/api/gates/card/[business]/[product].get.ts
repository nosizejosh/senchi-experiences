import { answerGateCard } from '../../../../utils/gateCard'

/** GET /api/gates/card/:business/:product — the same for one thing they do */
export default defineEventHandler(event => answerGateCard(event))
