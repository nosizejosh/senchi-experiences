import { answerPublicGate } from '../../../../utils/gateAnswer'

/** GET /api/gates/at/:business — public (#1307, D484): the way to a business's gate, while something of theirs is on sale. `off` once it was and isn't; 404 for anything never sold and for no such business alike. 120 a minute per address */
export default defineEventHandler(event => answerPublicGate(event))
