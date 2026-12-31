import { z } from '../../../../shared/app/utils/zod'
import { OPS_TOOLS } from '../../../shared/utils/opsTools'
import { OPS_ARGS } from '../../ops/args'
import { requireOpsCaller } from '../../utils/opsCall'

/** GET /api/ops — a desk's token (#1092, D497): whose it is, and each tool it may call with what that takes */
export default defineEventHandler(async (event) => {
  const { caller } = await requireOpsCaller(event)
  return { desk: caller.desk, tools: caller.tools.map(name => ({ name, kind: OPS_TOOLS[name].kind, does: OPS_TOOLS[name].does, call: `POST /api/ops/${name}`, takes: z.toJSONSchema(OPS_ARGS[name]) })) }
})
