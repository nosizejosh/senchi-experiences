/**
 * The device and network matrix (D64): each round covers every section on
 * these cells. Phones for guest tests, a laptop for back-office tests;
 * sys-admin tests stay with Josh. Shares from StatCounter, August 2026.
 */
export type LabNetwork = 'wifi' | '4g' | '3g' | 'patchy'
export interface LabCell { key: string, label: string, kinds: string[], browsers: string[], networks: LabNetwork[], access: 'guest' | 'backoffice' }

export const LAB_CELLS: LabCell[] = [
  { key: 'iphone-safari-4g', label: 'iPhone · Safari · 4G', kinds: ['iphone'], browsers: ['safari'], networks: ['4g'], access: 'guest' },
  { key: 'samsung-chrome-wifi', label: 'Samsung · Chrome · Wi-Fi', kinds: ['samsung'], browsers: ['chrome'], networks: ['wifi'], access: 'guest' },
  { key: 'tecno-chrome-slow', label: 'Tecno or Infinix · Chrome · 3G or patchy', kinds: ['tecno-infinix'], browsers: ['chrome'], networks: ['3g', 'patchy'], access: 'guest' },
  { key: 'android-opera-4g', label: 'Android · Opera · 4G', kinds: ['samsung', 'tecno-infinix', 'android-other'], browsers: ['opera'], networks: ['4g'], access: 'guest' },
  { key: 'laptop-wifi', label: 'Laptop · Chrome or Edge · Wi-Fi', kinds: ['laptop'], browsers: ['chrome', 'edge'], networks: ['wifi'], access: 'backoffice' }
]

export const NETWORK_LABELS: Record<LabNetwork, string> = { 'wifi': 'Wi-Fi', '4g': '4G', '3g': '3G', 'patchy': 'Patchy' }

export const labCell = (key: string) => LAB_CELLS.find(c => c.key === key)

/** The cells a test needs: phones for guest tests, the laptop for back-office tests, none for sys-admin tests */
export const cellsForAccess = (access: string) => LAB_CELLS.filter(c => c.access === access)

/** Does a report's phone, browser and network fit the cell it was assigned? */
export function fitsCell(cell: LabCell, r: { deviceKind: string, browser: string, network: string }) {
  return cell.kinds.includes(r.deviceKind) && cell.browsers.includes(r.browser) && (cell.networks as string[]).includes(r.network)
}

/** Can a tester with these devices cover the cell? */
export const canCover = (cell: LabCell, devices: Array<{ kind: string, browsers?: string[] }>) =>
  devices.some(d => cell.kinds.includes(d.kind) && (d.browsers ?? []).some(b => cell.browsers.includes(b)))
