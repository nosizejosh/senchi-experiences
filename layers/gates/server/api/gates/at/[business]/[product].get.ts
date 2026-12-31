import { answerPublicGate } from '../../../../utils/gateAnswer'

/** GET /api/gates/at/:business/:product — the same for one thing they do: its own gate, or theirs. This is the link guests are sent, so a gate given to it later is what it then shows */
export default defineEventHandler(event => answerPublicGate(event))
