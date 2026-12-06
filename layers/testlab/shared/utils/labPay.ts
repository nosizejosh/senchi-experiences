/**
 * Test Lab pay (D64). Rates are configuration (System → Test Lab → Pay),
 * estimates from Finance until Josh agrees them. All money in pesewas.
 */
export interface LabPaySettings {
  /** Per verified hour */
  ratePesewas: number
  /** Per accepted failure that opened a new issue */
  bonusPesewas: number
  /** The bonus can't exceed this share of the month's base */
  bonusCapPercent: number
  /** Hours a tester is given per month */
  hoursPerTester: number
  /** All testers together, per month */
  monthlyCapPesewas: number
  /** Verified minutes are at most this many times a test's standard time */
  verifiedFactor: number
}

export const DEFAULT_LAB_PAY: LabPaySettings = {
  ratePesewas: 3500,
  bonusPesewas: 1000,
  bonusCapPercent: 10,
  hoursPerTester: 8,
  monthlyCapPesewas: 250000,
  verifiedFactor: 1.5
}

/** The most verified minutes a report can earn: the minutes logged, at most factor × standard */
export const maxVerifiedMinutes = (logged: number, standard: number, factor: number) =>
  Math.max(0, Math.min(logged, Math.ceil(standard * factor)))

export interface PayLine { testerId: string, verifiedMinutes: number, newIssues: number, basePesewas: number, bonusPesewas: number, totalPesewas: number, overHours: boolean }

/** One month's pay per tester from their accepted reports reviewed that month */
export function monthPay(reports: Array<{ testerId: string, verifiedMinutes: number | null, newIssue: boolean }>, s: LabPaySettings) {
  const by = new Map<string, { minutes: number, issues: number }>()
  for (const r of reports) {
    const t = by.get(r.testerId) ?? { minutes: 0, issues: 0 }
    t.minutes += r.verifiedMinutes ?? 0
    if (r.newIssue) t.issues++
    by.set(r.testerId, t)
  }
  const lines: PayLine[] = [...by].map(([testerId, t]) => {
    const basePesewas = Math.round(t.minutes / 60 * s.ratePesewas)
    const bonusPesewas = Math.min(t.issues * s.bonusPesewas, Math.floor(basePesewas * s.bonusCapPercent / 100))
    return { testerId, verifiedMinutes: t.minutes, newIssues: t.issues, basePesewas, bonusPesewas, totalPesewas: basePesewas + bonusPesewas, overHours: t.minutes > s.hoursPerTester * 60 }
  })
  const totalPesewas = lines.reduce((n, l) => n + l.totalPesewas, 0)
  return { lines, totalPesewas, overCap: totalPesewas > s.monthlyCapPesewas }
}

export const cedis = (pesewas: number) => `GH₵${(pesewas / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
