import { and, eq, inArray, isNull } from 'drizzle-orm'
import { platformSetting, testCase } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { DEFAULT_LAB_PAY, type LabPaySettings } from '../../shared/utils/labPay'
import { labCell } from '../../shared/utils/labMatrix'

export const LAB_PAY_KEY = 'testlab.pay'

/** Pay settings from System → Test Lab → Pay, over the defaults (D64) */
export async function labPaySettings(): Promise<LabPaySettings> {
  const [row] = await getAdminDB().select({ value: platformSetting.value }).from(platformSetting).where(eq(platformSetting.key, LAB_PAY_KEY)).limit(1)
  return { ...DEFAULT_LAB_PAY, ...(row?.value as Partial<LabPaySettings> | undefined) }
}

/** The live tests an assignment covers: its section, and the access its cell is for */
export async function casesForAssignments(as: Array<{ planId: string, section: string, cell: string }>) {
  if (!as.length) return []
  const planIds = [...new Set(as.map(a => a.planId))]
  const cases = await getAdminDB().select().from(testCase)
    .where(and(inArray(testCase.planId, planIds), isNull(testCase.retiredAt)))
  return as.map(a => cases
    .filter(c => c.planId === a.planId && c.section === a.section && c.access === labCell(a.cell)?.access)
    .sort((x, y) => x.sortOrder - y.sortOrder))
}

/** First day of a month and of the next, from YYYY-MM (Accra is UTC) */
export function monthRange(month: string | undefined) {
  const m = /^(\d{4})-(\d{2})$/.exec(month ?? '') ?? (() => { const d = new Date(); return [null, String(d.getUTCFullYear()), String(d.getUTCMonth() + 1).padStart(2, '0')] })()
  const from = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1))
  const to = new Date(Date.UTC(Number(m[1]), Number(m[2]), 1))
  return { month: `${m[1]}-${m[2]}`, from, to }
}
