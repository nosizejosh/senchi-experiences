/**
 * A spreadsheet file, read on the owner's own device and never sent (#1119,
 * D529): the first sheet of an .xlsx, or a .csv, as plain text cells. Values
 * only: a formula is skipped for what it last showed, a link is its words,
 * and nothing in the file is run or asked for. It is read by looking for the
 * few tags that hold values, so an entity the file declares is never filled
 * in. Loaded on Your cars alone, as a part of its own (9 KB); `fflate` (MIT)
 * unpacks and packs the .xlsx.
 */
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { readDelimited } from '../../shared/utils/fleetSheet'

export interface SheetLimits { rows: number, mb: number }
/** What the page shows a person as it is: why a file can't be read */
export class SheetFileError extends Error {}

/** A few rows over the limit: titles and headings above the cars */
const HEAD_ROWS = 10
const COLUMNS_MOST = 60
/** How far down a sheet is looked at, its empty rows included */
const ROWS_LOOKED_AT = 20_000
const CELL_MOST = 300
/** What one part of the file may unpack to. An honest sheet of a thousand cars is a tenth of it */
const PART_MOST_MB = 20
const NOT_A_SHEET = 'Choose an .xlsx or .csv file. In Excel or Google Sheets, save or download your sheet as one of those.'
const CANT_READ = 'We couldn\'t read that file. Save it again as .xlsx or .csv, or copy the rows and paste them in.'

const starts = (b: Uint8Array, sig: number[]) => sig.every((v, i) => b[i] === v)

export async function readSheetFile(file: Pick<File, 'name' | 'size' | 'arrayBuffer'>, limits: SheetLimits): Promise<{ cells: string[][], more: boolean }> {
  // A big photo is the wrong file, not one to make smaller
  if (file.size > limits.mb * 1024 * 1024) throw new SheetFileError(!/\.(xlsx|csv|tsv|txt)$/i.test(file.name) ? NOT_A_SHEET : `That file is over ${limits.mb} MB. Save only the sheet with your cars.`)
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (!bytes.length) throw new SheetFileError('That file has nothing in it.')
  const zip = starts(bytes, [0x50, 0x4B, 3, 4])
  // An old .xls, or an .xlsx with a password; then a picture, a PDF, anything else with bytes no text has
  if (!zip && (starts(bytes, [0xD0, 0xCF, 0x11, 0xE0]) || isBinary(bytes))) throw new SheetFileError(NOT_A_SHEET)
  const most = limits.rows + HEAD_ROWS
  // Counted by rows with something in them: borders drawn down to row 1,000 aren't a thousand cars
  let used = 0
  let last = -1
  let more = false
  const cells = zip ? fromXlsx(bytes, most) : readDelimited(asText(bytes))
  for (const [i, r] of cells.entries()) {
    if (!r.some(c => c.trim())) continue
    if (used === most) { more = true; break }
    used++
    last = i
  }
  if (!used) throw new SheetFileError('That file has nothing in it.')
  return { cells: cells.slice(0, last + 1).map(r => r.slice(0, COLUMNS_MOST).map(c => c.slice(0, CELL_MOST))), more }
}

const isBinary = (b: Uint8Array) => !starts(b, [0xFF, 0xFE]) && !starts(b, [0xFE, 0xFF]) && b.subarray(0, 2000).some(v => v < 9 || (v > 13 && v < 32))
/** UTF-8; UTF-16 when it says so; otherwise as Excel for Windows saves a .csv */
function asText(b: Uint8Array): string {
  if (starts(b, [0xFF, 0xFE])) return new TextDecoder('utf-16le').decode(b)
  if (starts(b, [0xFE, 0xFF])) return new TextDecoder('utf-16be').decode(b)
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b) }
  catch { return new TextDecoder('windows-1252').decode(b) }
}

// ---- .xlsx: a zip of XML parts

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'' }
const point = (n: number) => n > 0 && n <= 0x10FFFF && !(n >= 0xD800 && n <= 0xDFFF) ? String.fromCodePoint(n) : ''
/** The five names XML has and numbers; any other stays as it was typed */
const plainText = (s: string) => s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w+));/gi, (all, hex, dec, name) => hex ? point(Number.parseInt(hex, 16)) : dec ? point(Number(dec)) : NAMED[name] ?? all)
const attr = (tag: string, name: string) => new RegExp(`(?:^|\\s)(?:\\w+:)?${name}\\s*=\\s*"([^"]*)"`).exec(tag)?.[1]
/**
 * Every `<tag …>inside</tag>` and `<tag …/>`, whatever its prefix. Goes along
 * the text once: a tag that is never closed ends it, so a broken file can't
 * make it start over from each one.
 */
function* each(xml: string, tag: string): Generator<{ attrs: string, inside: string }> {
  const open = new RegExp(`<(?:\\w{1,20}:)?${tag}(\\s[^<>]{0,2000})?>`, 'g')
  const close = new RegExp(`</(?:\\w{1,20}:)?${tag}\\s{0,20}>`, 'g')
  for (let m = open.exec(xml); m; m = open.exec(xml)) {
    if (m[1]?.endsWith('/') || m[0].endsWith('/>')) { yield { attrs: m[1] ?? '', inside: '' }; continue }
    close.lastIndex = open.lastIndex
    const end = close.exec(xml)
    if (!end) return
    yield { attrs: m[1] ?? '', inside: xml.slice(open.lastIndex, end.index) }
    open.lastIndex = close.lastIndex
  }
}
/** The words of a cell: its runs joined, without the reading aids Japanese sheets add */
const words = (xml: string) => { const aids = new Set([...each(xml, 'rPh')].flatMap(r => [...each(r.inside, 't')].map(t => t.inside))); return [...each(xml, 't')].filter(t => !aids.size || !aids.has(t.inside)).map(t => plainText(t.inside)).join('') }
/** "AB12" → 27 */
const columnOf = (ref: string) => [...(/^[A-Z]{1,3}/.exec(ref)?.[0] ?? '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1

function fromXlsx(bytes: Uint8Array, mostRows: number): string[][] {
  let big = false
  /** Only the parts asked for, and none that says it unpacks to more than a sheet would: nothing else in the zip is opened */
  const parts = (want: (name: string) => boolean) => {
    try {
      return unzipSync(bytes, { filter: (f) => {
        if (!want(f.name)) return false
        if (f.originalSize > PART_MOST_MB * 1024 * 1024) { big = true; return false }
        return true
      } })
    }
    catch { throw new SheetFileError(CANT_READ) }
  }
  const found = parts(n => n === 'xl/workbook.xml' || n === 'xl/_rels/workbook.xml.rels' || n === 'xl/sharedStrings.xml')
  const text = (name: string) => found[name] ? strFromU8(found[name]) : ''
  const first = [...each(text('xl/workbook.xml'), 'sheet')][0]
  const target = [...each(text('xl/_rels/workbook.xml.rels'), 'Relationship')].find(r => attr(r.attrs, 'Id') === attr(first?.attrs ?? '', 'id'))
  const path = (attr(target?.attrs ?? '', 'Target') ?? 'worksheets/sheet1.xml').replace(/^\/?(xl\/)?/, 'xl/')
  const sheet = parts(n => n === path)[path]
  if (big) throw new SheetFileError('That file has too much in it. Save only the sheet with your cars.')
  if (!sheet) throw new SheetFileError(CANT_READ)
  const shared = [...each(text('xl/sharedStrings.xml'), 'si')].map(s => words(s.inside))
  const out: string[][] = []
  let used = 0
  for (const row of each(strFromU8(sheet), 'row')) {
    const at = Number(attr(row.attrs, 'r') ?? out.length + 1) - 1
    if (!(at >= 0) || at >= ROWS_LOOKED_AT) break
    const cells: string[] = []
    for (const c of each(row.inside, 'c')) {
      const col = attr(c.attrs, 'r') ? columnOf(attr(c.attrs, 'r')!) : cells.length
      if (col < 0 || col >= COLUMNS_MOST) continue
      const kind = attr(c.attrs, 't')
      const v = [...each(c.inside, 'v')][0]?.inside ?? ''
      const value = kind === 's' ? shared[Number(v)] ?? '' : kind === 'inlineStr' ? words(c.inside) : kind === 'b' ? v === '1' ? 'Yes' : 'No' : kind === 'e' ? '' : plainText(v)
      if (!value) continue
      while (cells.length < col) cells.push('')
      cells[col] = value
    }
    if (!cells.length) continue
    while (out.length < at) out.push([])
    out[at] = cells
    // One more than are read, to say there were more
    if (++used > mostRows) break
  }
  return out
}

// ---- Our sheet, written

const escaped = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/[^\t\n\r -\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
const columnName = (i: number): string => (i >= 26 ? columnName(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + i % 26)
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
/** An .xlsx of words alone: a value that looks like a formula is words in it too. The first row is bold and stays in view */
export function writeSheetFile(rows: string[][], name = 'Your cars'): Uint8Array {
  const body = rows.map((r, i) => `<row r="${i + 1}">${r.map((v, c) => v ? `<c r="${columnName(c)}${i + 1}" t="inlineStr"${i ? '' : ' s="1"'}><is><t xml:space="preserve">${escaped(v)}</t></is></c>` : '').join('')}</row>`).join('')
  const wide = Math.max(...rows.map(r => r.length), 1)
  return zipSync(Object.fromEntries(Object.entries({
    '[Content_Types].xml': `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    '_rels/.rels': `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${XML}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="${escaped(name)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `${XML}<styleSheet xmlns="${MAIN}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>`,
    'xl/worksheets/sheet1.xml': `${XML}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="${wide}" width="17" customWidth="1"/></cols><sheetData>${body}</sheetData></worksheet>`
  }).map(([k, v]) => [k, strToU8(v)])))
}
