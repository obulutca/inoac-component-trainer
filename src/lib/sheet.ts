import { deliverFile } from './deliver'

/**
 * Reads spreadsheet data into rows of text, without third-party code:
 * - .xlsx: unzipped with the browser's own DecompressionStream, XML read with DOMParser (first sheet only)
 * - .csv / .tsv / text pasted from Excel: comma, semicolon or tab separated
 */

export type Rows = string[][]

const MAX_SIZE = 12 * 1024 * 1024
const TOO_LARGE = 'File too large. Split it into smaller files (up to 12 MB each).'
const BAD_BOOK = 'Could not read this Excel file. Save it again as .xlsx.'
class SheetError extends Error {}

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
  if (input.length > MAX_SIZE) throw new SheetError(TOO_LARGE)
  if (input.includes('\0') || input.includes('\uFFFD')) throw new SheetError('Save the file as UTF-8 CSV or .xlsx.')
  const text = input.replace(/^﻿/, '')
  const d = guessDelimiter(text)
  const rows: Rows = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  let cells = 0
  for (let i = 0; i < text.length; i++) {
    if (row.length >= 512 || rows.length >= 50000 || cells >= 1000000 || cell.length > 32767) throw new SheetError(TOO_LARGE)
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"'
        i++
      } else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"' && cell === '') quoted = true
    else if (ch === d) {
      cells++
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
  if (quoted) throw new SheetError('Missing closing quote. Check the file and try again.')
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
    if (view.getUint32(p, true) !== 0x02014b50) throw new SheetError(BAD_BOOK)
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

async function readZipText(buf: ArrayBuffer, entry: ZipEntry, account: (bytes: number) => void): Promise<string> {
  const view = new DataView(buf)
  if (view.getUint32(entry.localOffset, true) !== 0x04034b50) throw new SheetError(BAD_BOOK)
  const nameLen = view.getUint16(entry.localOffset + 26, true)
  const extraLen = view.getUint16(entry.localOffset + 28, true)
  const start = entry.localOffset + 30 + nameLen + extraLen
  const data = new Uint8Array(buf, start, entry.compressedSize)
  if (entry.method === 0) {
    account(data.byteLength)
    return new TextDecoder().decode(data)
  }
  if (entry.method !== 8) throw new Error('This Excel file uses a packing method the app cannot read. Save it again in Excel.')
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Response(stream.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      account(chunk.byteLength)
      controller.enqueue(chunk)
    },
  }))).text()
}

function xml(text: string): Document {
  if (text.includes('<!DOCTYPE')) throw new SheetError(BAD_BOOK)
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  if (doc.querySelector('parsererror')) throw new SheetError(BAD_BOOK)
  return doc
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
  if (file.size > MAX_SIZE) throw new SheetError(TOO_LARGE)
  try {
    return await parseWorkbook(file)
  } catch (e) {
    if (e instanceof SheetError) throw e
    throw new SheetError(BAD_BOOK)
  }
}

async function parseWorkbook(file: Blob): Promise<SheetRows[]> {
  // Count actual expanded bytes across sheets, including compressed XML.
  let remaining = 48 * 1024 * 1024
  function account(bytes: number) {
    remaining -= bytes
    if (remaining < 0) throw new SheetError(TOO_LARGE)
  }
  const buf = await file.arrayBuffer()
  const zip = readZipDirectory(buf)
  const text = async (name: string) => {
    const e = zip.get(name)
    return e ? readZipText(buf, e, account) : null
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
      if (!target) throw new SheetError(BAD_BOOK)
      const path = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`
      sheets.push({ name: sh.getAttribute('name') ?? '', path })
    }
  }
  if (!sheets.length) throw new SheetError(BAD_BOOK)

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
  let remainingCells = 1000000
  for (const sh of sheets) {
    const sheet = await text(sh.path)
    if (!sheet) throw new SheetError(BAD_BOOK)
    const rows: Rows = []
    for (const r of all(xml(sheet), 'row')) {
      const row: string[] = []
      for (const c of all(r, 'c')) {
        const ref = c.getAttribute('r')
        const col = ref ? columnIndex(ref) : row.length
        if (col < 0) throw new SheetError(BAD_BOOK)
        if (col >= 512) throw new SheetError(TOO_LARGE)
        const type = c.getAttribute('t')
        const v = all(c, 'v')[0]?.textContent ?? ''
        let value = v
        if (type === 's' && (!v || shared[Number(v)] === undefined)) throw new SheetError(BAD_BOOK)
        if (type === 's') value = shared[Number(v)]
        else if (type === 'inlineStr') value = all(c, 't').map((t) => t.textContent ?? '').join('')
        else if (type === 'b') value = v === '1' ? 'TRUE' : 'FALSE'
        else if (type === 'e') value = ''
        while (row.length < col) row.push('')
        row[col] = value.trim()
      }
      const index = Number(r.getAttribute('r') ?? rows.length + 1) - 1
      if (!Number.isInteger(index) || index < rows.length) throw new SheetError(BAD_BOOK)
      remainingCells -= index - rows.length + Math.max(1, row.length)
      if (index >= 50000 || remainingCells < 0) throw new SheetError(TOO_LARGE)
      while (rows.length < index) rows.push([])
      rows[index] = row
    }
    out.push({ name: sh.name, rows })
  }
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
  if (file.size > MAX_SIZE) throw new SheetError(TOO_LARGE)
  const rows = parseDelimited(await file.text())
  if (!rows.length) throw new SheetError('This file is empty.')
  return rows
}

/** CSV text that Excel opens with the right characters (UTF-8 with BOM). */
export function toCsv(rows: Rows): Blob {
  const esc = (v: string) => {
    // CSV quoting alone does not stop Excel from evaluating formulas.
    const text = /^[\s\x00-\x1f]*(?:[=+@-]|0\d)/.test(v) ? "'" + v : v
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  const body = rows.map((r) => r.map(esc).join(',')).join('\r\n')
  return new Blob(['﻿' + body], { type: 'text/csv;charset=utf-8' })
}

/** Saves a made file: a download, or the share sheet on phones and in the home-screen app (see deliverFile). */
export function downloadBlob(blob: Blob, filename: string): Promise<boolean> {
  return deliverFile(new File([blob], filename, { type: blob.type || 'application/octet-stream' }))
}
