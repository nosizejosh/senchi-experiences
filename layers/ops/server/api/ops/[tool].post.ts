import { opsCall, requireOpsCaller } from '../../utils/opsCall'

/** POST /api/ops/:tool — a desk's token, for the tools it names (#1092, D497): the arguments as JSON, the answer as JSON. The same call as the MCP server's (`/api/ops/mcp`) */
export default defineEventHandler(async (event) => {
  const { caller, rules } = await requireOpsCaller(event)
  const args = await readOpsBody(event)
  return await opsCall(caller, rules, getRouterParam(event, 'tool') ?? '', args)
})
