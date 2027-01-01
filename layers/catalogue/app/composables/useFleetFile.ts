import type { FleetData } from './useFleet'

/**
 * An owner's spreadsheet, chosen or pasted, and our own sheet to fill in
 * (#1119, D529): Your cars and the application use the same. What reads and
 * writes an .xlsx is a part of its own that no other page has.
 */
export function useFleetFile(data: Ref<FleetData | null | undefined>, slug: Ref<string>, toast: Pick<ReturnType<typeof useToast>, 'add'>) {
  const source = ref<{ n: number, cells: string[][], more: boolean, name: string } | null>(null)
  const reading = ref(false)
  const failed = ref('')
  let opened = 0
  async function read(file: File) {
    reading.value = true
    failed.value = ''
    const { readSheetFile, SheetFileError } = await import('../lib/fleetFile')
    try { source.value = { n: ++opened, ...await readSheetFile(file, { rows: data.value!.limits.sheetRows, mb: data.value!.limits.sheetMb }), name: file.name } }
    catch (e) { failed.value = e instanceof SheetFileError ? e.message : 'We couldn\'t read that file. Save it again as .xlsx or .csv, or copy the rows and paste them in.' }
    finally { reading.value = false }
  }
  /** The phone's or the computer's own picker, as for photos: the page carries no file field */
  function upload() {
    const el = document.createElement('input')
    el.type = 'file'
    el.accept = '.xlsx,.csv,.tsv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    el.hidden = true
    el.addEventListener('change', () => { const f = el.files?.[0]; el.remove(); if (f) void read(f) })
    el.addEventListener('cancel', () => el.remove())
    document.body.append(el)
    el.click()
  }
  /** Our sheet, with their cars already in it: change it, upload it, and only what changed is saved */
  async function ourSheet() {
    const d = data.value!
    const { writeSheetFile } = await import('../lib/fleetFile')
    const rows = d.cars.length ? fleetListed(d.cars).map(c => rowFor(c, d.types)) : exampleRows(d.types, d.area ?? d.areas.cities[0] ?? '')
    const url = URL.createObjectURL(new Blob([writeSheetFile([OUR_COLUMNS.map(c => c.heading), ...rows]).slice().buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: `${slug.value}-cars.xlsx` })
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
    if (!d.cars.length) toast.add({ title: 'Our sheet is in your downloads', description: 'Write over the two examples, then upload it here.', color: 'success' })
  }
  const pasted = (cells: string[][]) => { const most = data.value!.limits.sheetRows; source.value = { n: ++opened, cells: cells.slice(0, most + 1), more: cells.length > most + 1, name: 'What you pasted' } }
  return { source, reading, failed, upload, ourSheet, pasted }
}
