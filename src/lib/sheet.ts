/**
 * Reads spreadsheet data into rows of text, without third-party code:
 * - .xlsx: unzipped with the browser's own DecompressionStream, XML read with DOMParser (first sheet only)
 * - .csv / .tsv / text pasted from Excel: comma, semicolon or tab separated
 */

export type Rows = string[][]

// ---------------------------------------------------------------------------
// CSV / pasted cells
// ---------------------------------------------------------------------------

function guessDelimiter(text: string): string {
  const line = text.split(/\r?\n/, 1)[0] ?? ''
  const counts: Array<[string, number]> = [
    ['\t', line.split('\t').length],
    [';', line.split(';').length],
    [',', line.split(',').length],
  ]
  counts.sort((a, b) => b[1] - a[1])
  return counts[0][1] > 1 ? counts[0][0] : ','
}

/** Splits delimited text, honouring "quoted, values" and "" escapes. */
export function parseDelimited(input: string): Rows {
  const text = input.replace(/^﻿/, '')
  const d = guessDelimiter(text)
  const rows: Rows = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"'
        i++
      } else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"' && cell === '') quoted = true
    else if (ch === d) {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += ch
  }
  if (cell !== '' || row.length) {
    row.push(cell)
    rows.push(row)
  }
  return tidy(rows)
}

/** Trims cells and drops fully empty rows. */
function tidy(rows: Rows): Rows {
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ''))
}

// ---------------------------------------------------------------------------
// XLSX
// ---------------------------------------------------------------------------

interface ZipEntry {
  name: string
  method: number
  compressedSize: number
  localOffset: number
}

function readZipDirectory(buf: ArrayBuffer): Map<string, ZipEntry> {
  const view = new DataView(buf)
  let eocd = -1
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('This file is not a valid Excel (.xlsx) file.')
  const count = view.getUint16(eocd + 10, true)
  let p = view.getUint32(eocd + 16, true)
  const entries = new Map<string, ZipEntry>()
  const decoder = new TextDecoder()
  for (let n = 0; n < count; n++) {
    if (view.getUint32(p, true) !== 0x02014b50) break
    const method = view.getUint16(p + 10, true)
    const compressedSize = view.getUint32(p + 20, true)
    const nameLen = view.getUint16(p + 28, true)
    const extraLen = view.getUint16(p + 30, true)
    const commentLen = view.getUint16(p + 32, true)
    const localOffset = view.getUint32(p + 42, true)
    const name = decoder.decode(new Uint8Array(buf, p + 46, nameLen))
    entries.set(name, { name, method, compressedSize, localOffset })
    p += 46 + nameLen + extraLen + commentLen
  }
  return entries
}

async function readZipText(buf: ArrayBuffer, entry: ZipEntry): Promise<string> {
  const view = new DataView(buf)
  const nameLen = view.getUint16(entry.localOffset + 26, true)
  const extraLen = view.getUint16(entry.localOffset + 28, true)
  const start = entry.localOffset + 30 + nameLen + extraLen
  const data = new Uint8Array(buf, start, entry.compressedSize)
  if (entry.method === 0) return new TextDecoder().decode(data)
  if (entry.method !== 8) throw new Error('This Excel file uses a packing method the app cannot read. Save it again in Excel.')
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Response(stream).text()
}

function xml(text: string): Document {
  return new DOMParser().parseFromString(text, 'application/xml')
}

function all(node: Document | Element, tag: string): Element[] {
  return Array.from(node.getElementsByTagNameNS('*', tag))
}

function columnIndex(ref: string): number {
  const letters = ref.replace(/[^A-Z]/gi, '').toUpperCase()
  let n = 0
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

export interface SheetRows {
  name: string
  /** rows[i] = Excel row i + 1 (missing rows are empty), cells trimmed. */
  rows: Rows
}

/** Every visible worksheet of an .xlsx file, in workbook order, with row positions kept. */
export async function readWorkbook(file: Blob): Promise<SheetRows[]> {
  const buf = await file.arrayBuffer()
  const zip = readZipDirectory(buf)
  const text = async (name: string) => {
    const e = zip.get(name)
    return e ? readZipText(buf, e) : null
  }

  const sheets: Array<{ name: string; path: string }> = []
  const workbook = await text('xl/workbook.xml')
  const rels = await text('xl/_rels/workbook.xml.rels')
  if (workbook && rels) {
    const relList = all(xml(rels), 'Relationship')
    for (const sh of all(xml(workbook), 'sheet')) {
      if (sh.getAttribute('state') === 'hidden' || sh.getAttribute('state') === 'veryHidden') continue
      const rid = sh.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ?? sh.getAttribute('r:id')
      const target = relList.find((r) => r.getAttribute('Id') === rid)?.getAttribute('Target')
      if (!target) continue
      const path = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`
      sheets.push({ name: sh.getAttribute('name') ?? '', path })
    }
  }
  if (!sheets.length) sheets.push({ name: 'Sheet1', path: 'xl/worksheets/sheet1.xml' })

  const shared: string[] = []
  const sst = await text('xl/sharedStrings.xml')
  if (sst) {
    for (const si of all(xml(sst), 'si')) {
      // Rich text has several runs; phonetic hints (rPh) are not part of the value.
      shared.push(
        all(si, 't')
          .filter((t) => t.parentElement?.localName !== 'rPh')
          .map((t) => t.textContent ?? '')
          .join(''),
      )
    }
  }

  const out: SheetRows[] = []
  for (const sh of sheets) {
    const sheet = await text(sh.path)
    if (!sheet) continue
    const rows: Rows = []
    for (const r of all(xml(sheet), 'row')) {
      const row: string[] = []
      for (const c of all(r, 'c')) {
        const ref = c.getAttribute('r')
        const col = ref ? columnIndex(ref) : row.length
        const type = c.getAttribute('t')
        const v = all(c, 'v')[0]?.textContent ?? ''
        let value = v
        if (type === 's') value = shared[Number(v)] ?? ''
        else if (type === 'inlineStr') value = all(c, 't').map((t) => t.textContent ?? '').join('')
        else if (type === 'b') value = v === '1' ? 'TRUE' : 'FALSE'
        else if (type === 'e') value = ''
        while (row.length < col) row.push('')
        row[col] = value.trim()
      }
      const index = Number(r.getAttribute('r') ?? rows.length + 1) - 1
      while (rows.length < index) rows.push([])
      rows[index] = row
    }
    out.push({ name: sh.name, rows })
  }
  if (!out.length) throw new Error('Could not find a sheet in this Excel file.')
  return out
}

/** First worksheet of an .xlsx file as rows of text (empty rows dropped). */
export async function readXlsx(file: Blob): Promise<Rows> {
  const [first] = await readWorkbook(file)
  return tidy(first.rows)
}

/** Any supported file: .xlsx, .csv, .tsv or .txt. */
export async function readSheetFile(file: File): Promise<Rows> {
  const name = file.name.toLowerCase()
  if (name.endsWith('.xlsx') || name.endsWith('.xlsm')) return readXlsx(file)
  if (name.endsWith('.xls')) throw new Error('Old .xls files cannot be read. In Excel use File > Save As > Excel Workbook (.xlsx).')
  return parseDelimited(await file.text())
}

/** CSV text that Excel opens with the right characters (UTF-8 with BOM). */
export function toCsv(rows: Rows): Blob {
  const esc = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
  const body = rows.map((r) => r.map(esc).join(',')).join('\r\n')
  return new Blob(['﻿' + body], { type: 'text/csv;charset=utf-8' })
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
