import { z } from '../../../shared/app/utils/zod'
import type { McpToolDef } from '../../../booking/server/mcp/protocol'
import { OPS_TOOLS, type OpsToolName } from '../../shared/utils/opsTools'
import { OPS_ARGS } from './args'

/** The ops tools as MCP describes them (#1092): the arguments from the same shapes the API checks. A desk sees its own alone */
export const opsMcpTools = (names: OpsToolName[]): McpToolDef[] => names.map((name) => {
  const t = OPS_TOOLS[name]
  return {
    name, title: t.label, description: `${t.does}.`,
    inputSchema: z.toJSONSchema(OPS_ARGS[name]) as Record<string, unknown>,
    annotations: { readOnlyHint: t.kind === 'reads', destructiveHint: false, idempotentHint: t.kind === 'reads', openWorldHint: false }
  }
})
