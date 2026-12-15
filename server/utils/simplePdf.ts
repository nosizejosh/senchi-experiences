/**
 * A plain PDF of text lines (#46): a title in Helvetica Bold and the body in
 * Courier, so columns line up. A4, as many pages as it needs, page numbers
 * at the foot. Built by hand, so no PDF library ships to the server. Text is
 * kept to the PDF standard fonts' characters: accents become plain letters
 * and GH₵ becomes GHS.
 */

const W = 595.28
const H = 841.89
const MARGIN = 42
const SIZE = 8.5
const LEAD = 11.5

/** Plain characters the standard fonts carry */
export function pdfText(s: string): string {
  return s.replace(/GH₵/g, 'GHS ').replace(/[ɔƆ]/g, m => (m === 'ɔ' ? 'o' : 'O')).replace(/[ɛƐ]/g, m => (m === 'ɛ' ? 'e' : 'E'))
    .replace(/[‘’]/g, '\'').replace(/[“”]/g, '"').replace(/[–—−]/g, '-').replace(/…/g, '...').replace(/·/g, '-')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^\x20-\x7E]/g, '')
}

const esc = (s: string) => pdfText(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')

/** Builds the PDF: `title` on the first page, then `lines` (Courier); `footer` on every page with its number */
export function textPdf(o: { title: string, lines: string[], footer?: string }): Buffer {
  const perPage = Math.floor((H - 2 * MARGIN - 40) / LEAD)
  const pages: string[][] = []
  for (let i = 0; i < Math.max(1, o.lines.length); i += perPage) pages.push(o.lines.slice(i, i + perPage))

  const objects: string[] = []
  const add = (body: string) => objects.push(body) // object number = index + 1
  add('<< /Type /Catalog /Pages 2 0 R >>')
  add('') // pages, filled in below
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>')
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>')
  const kids: number[] = []
  pages.forEach((lines, n) => {
    let y = H - MARGIN
    const ops: string[] = []
    if (n === 0) {
      ops.push(`BT /F1 13 Tf ${MARGIN} ${(y - 13).toFixed(2)} Td (${esc(o.title)}) Tj ET`)
      y -= 30
    }
    for (const line of lines) {
      y -= LEAD
      ops.push(`BT /F2 ${SIZE} Tf ${MARGIN} ${y.toFixed(2)} Td (${esc(line)}) Tj ET`)
    }
    const foot = `${o.footer ? `${o.footer}   ` : ''}Page ${n + 1} of ${pages.length}`
    ops.push(`BT /F2 7.5 Tf ${MARGIN} ${(MARGIN - 14).toFixed(2)} Td (${esc(foot)}) Tj ET`)
    const stream = ops.join('\n')
    add(`<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`)
    const contents = objects.length
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contents} 0 R >>`)
    kids.push(objects.length)
  })
  objects[1] = `<< /Type /Pages /Kids [${kids.map(k => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`

  let out = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out, 'latin1'))
    out += `${i + 1} 0 obj\n${body}\nendobj\n`
  })
  const xref = Buffer.byteLength(out, 'latin1')
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(out, 'latin1')
}
