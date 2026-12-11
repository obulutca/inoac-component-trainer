/**
 * Writes a real Excel workbook (.xlsx) in the browser, without third-party code (K-17):
 * cells, formulas, a fixed set of styles, drop-down lists, warnings in colour, frozen headings,
 * hidden sheets and named ranges. The zip is packed with the browser's own CompressionStream.
 */

/** The styles the template uses. Index = position in cellXfs below. */
export const S = {
  plain: 0,
  head: 1, // white bold on navy: a column people fill in
  input: 2, // yellow, text format (keeps leading zeros in part numbers)
  auto: 3, // grey: filled in by a formula
  title: 4,
  hint: 5, // small grey italic, wraps
  body: 6, // wraps
  bold: 7,
  status: 8, // big bold
  inputNum: 9, // yellow, whole numbers, centred
  autoCenter: 10,
  check: 11, // grey, bold: the Check column
  headAuto: 12, // dark text on grey: a column filled in by itself
  headSlot: 13, // light blue, dashed: room for a new column
  legendInput: 14,
  legendAuto: 15,
  legendBad: 16,
  legendNote: 17,
  step: 18, // bold navy number, top aligned
  section: 19, // bold navy heading
  tableHead: 20, // bold, grey fill, border
  tableCell: 21, // border
  tableNum: 22, // border, centred
} as const
export type StyleId = (typeof S)[keyof typeof S]

/** Conditional formats: red = problem, green = fine, amber = note. */
export const DXF = { bad: 0, good: 1, note: 2 } as const

export interface Cell {
  v?: string | number
  f?: string
  s?: StyleId
}

export interface Validation {
  sqref: string
  /** any = no rule, only the prompt that appears when the cell is selected */
  type: 'list' | 'whole' | 'any'
  formula1?: string
  operator?: 'greaterThanOrEqual' | 'between'
  formula2?: string
  /** stop = refuse other values, warning = ask "keep it?" */
  errorStyle?: 'stop' | 'warning'
  errorTitle?: string
  error?: string
  promptTitle?: string
  prompt?: string
}

export interface Conditional {
  sqref: string
  formula: string
  dxf: number
}

export interface SheetSpec {
  name: string
  hidden?: boolean
  tabColor?: string
  cols: Array<{ width: number; style?: StyleId; hidden?: boolean }>
  /** rows[r] = cells of Excel row r+1 (null = empty cell) */
  rows: Array<Array<Cell | null> | undefined>
  heights?: Record<number, number>
  /** Rows above this (1-based) stay on screen while scrolling. */
  freezeRows?: number
  merges?: string[]
  validations?: Validation[]
  conditional?: Conditional[]
  /** Cell selected when the sheet opens. */
  active?: string
}

export interface DefinedName {
  name: string
  ref: string
}

// ---------------------------------------------------------------------------

export function colName(index: number): string {
  let n = index + 1
  let s = ''
  while (n > 0) {
    const m = (n - 1) % 26
    s = String.fromCharCode(65 + m) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

/** Sheet name as it must appear inside a formula: 'Components per program'!A1 */
export function sheetRef(name: string): string {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ? name : `'${name.replace(/'/g, "''")}'`
}

function esc(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
}

function cellXml(ref: string, c: Cell): string {
  const s = c.s ? ` s="${c.s}"` : ''
  if (c.f !== undefined) return `<c r="${ref}"${s}><f>${esc(c.f)}</f></c>`
  if (typeof c.v === 'number') return `<c r="${ref}"${s}><v>${c.v}</v></c>`
  if (typeof c.v === 'string' && c.v !== '') return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(c.v)}</t></is></c>`
  return `<c r="${ref}"${s}/>`
}

function sheetXml(sh: SheetSpec, selected: boolean): string {
  const out: string[] = []
  out.push('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>')
  out.push(
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
  )
  if (sh.tabColor) out.push(`<sheetPr><tabColor rgb="FF${sh.tabColor}"/></sheetPr>`)
  const active = sh.active ?? 'A1'
  const sel = selected ? ' tabSelected="1"' : ''
  if (sh.freezeRows) {
    const top = `A${sh.freezeRows + 1}`
    out.push(
      `<sheetViews><sheetView workbookViewId="0"${sel} zoomScale="110" zoomScaleNormal="110"><pane ySplit="${sh.freezeRows}" topLeftCell="${top}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="${active}" sqref="${active}"/></sheetView></sheetViews>`,
    )
  } else {
    out.push(
      `<sheetViews><sheetView workbookViewId="0"${sel} showGridLines="0" zoomScale="110" zoomScaleNormal="110"><selection activeCell="${active}" sqref="${active}"/></sheetView></sheetViews>`,
    )
  }
  out.push('<sheetFormatPr defaultRowHeight="18" customHeight="1"/>')
  if (sh.cols.length) {
    out.push('<cols>')
    sh.cols.forEach((c, i) => {
      const style = c.style ? ` style="${c.style}"` : ''
      const hidden = c.hidden ? ' hidden="1"' : ''
      out.push(`<col min="${i + 1}" max="${i + 1}" width="${c.width}" customWidth="1"${style}${hidden}/>`)
    })
    out.push('</cols>')
  }
  out.push('<sheetData>')
  sh.rows.forEach((row, r) => {
    if (!row) return
    const h = sh.heights?.[r + 1]
    const ht = h ? ` ht="${h}" customHeight="1"` : ''
    const cells = row.map((c, i) => (c ? cellXml(`${colName(i)}${r + 1}`, c) : '')).join('')
    out.push(`<row r="${r + 1}"${ht}>${cells}</row>`)
  })
  out.push('</sheetData>')
  if (sh.merges?.length) {
    out.push(`<mergeCells count="${sh.merges.length}">${sh.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`)
  }
  let priority = 1
  for (const c of sh.conditional ?? []) {
    out.push(
      `<conditionalFormatting sqref="${c.sqref}"><cfRule type="expression" dxfId="${c.dxf}" priority="${priority++}"><formula>${esc(c.formula)}</formula></cfRule></conditionalFormatting>`,
    )
  }
  if (sh.validations?.length) {
    out.push(`<dataValidations count="${sh.validations.length}">`)
    for (const v of sh.validations) {
      const attrs = [
        v.type === 'any' ? '' : `type="${v.type}"`,
        v.errorStyle && v.errorStyle !== 'stop' ? `errorStyle="${v.errorStyle}"` : '',
        v.operator ? `operator="${v.operator}"` : '',
        'allowBlank="1"',
        'showInputMessage="1"',
        v.type === 'any' ? '' : 'showErrorMessage="1"',
        v.errorTitle ? `errorTitle="${esc(v.errorTitle.slice(0, 32))}"` : '',
        v.error ? `error="${esc(v.error.slice(0, 255))}"` : '',
        v.promptTitle ? `promptTitle="${esc(v.promptTitle.slice(0, 32))}"` : '',
        v.prompt ? `prompt="${esc(v.prompt.slice(0, 255))}"` : '',
        `sqref="${v.sqref}"`,
      ]
        .filter(Boolean)
        .join(' ')
      const f1 = v.formula1 ? `<formula1>${esc(v.formula1)}</formula1>` : ''
      const f2 = v.formula2 ? `<formula2>${esc(v.formula2)}</formula2>` : ''
      out.push(f1 || f2 ? `<dataValidation ${attrs}>${f1}${f2}</dataValidation>` : `<dataValidation ${attrs}/>`)
    }
    out.push('</dataValidations>')
  }
  out.push('<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>')
  out.push('<pageSetup orientation="landscape" fitToHeight="0"/>')
  out.push('</worksheet>')
  return out.join('')
}

const NAVY = '141F5E'

function stylesXml(): string {
  const font = (opts: { b?: boolean; i?: boolean; sz?: number; color?: string }) =>
    `<font>${opts.b ? '<b/>' : ''}${opts.i ? '<i/>' : ''}<sz val="${opts.sz ?? 11}"/><color rgb="FF${opts.color ?? '1F2433'}"/><name val="Calibri"/><family val="2"/></font>`
  const fonts = [
    font({}), // 0
    font({ b: true, color: 'FFFFFF' }), // 1
    font({ b: true }), // 2
    font({ b: true, sz: 20, color: NAVY }), // 3
    font({ i: true, sz: 10, color: '5B6170' }), // 4
    font({ color: '4B5263' }), // 5
    font({ b: true, sz: 15 }), // 6
    font({ b: true, color: NAVY }), // 7
    font({ b: true, sz: 13, color: NAVY }), // 8
  ]
  const fill = (rgb: string) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${rgb}"/><bgColor indexed="64"/></patternFill></fill>`
  const fills = [
    '<fill><patternFill patternType="none"/></fill>', // 0
    '<fill><patternFill patternType="gray125"/></fill>', // 1
    fill(NAVY), // 2 header
    fill('FFF6CC'), // 3 input yellow
    fill('ECEEF2'), // 4 auto grey
    fill('E6EEFF'), // 5 new-column slot
    fill('FDE2E1'), // 6 bad
    fill('FFEFC7'), // 7 note
    fill('D9DCE3'), // 8 grey header
  ]
  const side = (style: string, rgb: string) => `<${'X'} style="${style}"><color rgb="FF${rgb}"/></${'X'}>`
  const box = (style: string, rgb: string) =>
    `<border>${['left', 'right', 'top', 'bottom'].map((p) => side(style, rgb).replace(/X/g, p)).join('')}<diagonal/></border>`
  const borders = [
    '<border><left/><right/><top/><bottom/><diagonal/></border>', // 0
    box('thin', 'C9CED8'), // 1
    box('dashed', '8EA3D9'), // 2
  ]
  type Xf = { font?: number; fill?: number; border?: number; numFmt?: number; align?: string }
  const xf = (x: Xf) => {
    const attrs = [
      `numFmtId="${x.numFmt ?? 0}"`,
      `fontId="${x.font ?? 0}"`,
      `fillId="${x.fill ?? 0}"`,
      `borderId="${x.border ?? 0}"`,
      'xfId="0"',
      x.numFmt ? 'applyNumberFormat="1"' : '',
      x.font ? 'applyFont="1"' : '',
      x.fill ? 'applyFill="1"' : '',
      x.border ? 'applyBorder="1"' : '',
      x.align ? 'applyAlignment="1"' : '',
    ]
      .filter(Boolean)
      .join(' ')
    return x.align ? `<xf ${attrs}><alignment ${x.align}/></xf>` : `<xf ${attrs}/>`
  }
  const center = 'horizontal="center" vertical="center"'
  const wrapTop = 'vertical="top" wrapText="1"'
  const xfs: Xf[] = [
    {}, // plain
    { font: 1, fill: 2, border: 1, align: `${center} wrapText="1"` }, // head
    { fill: 3, border: 1, numFmt: 49, align: 'vertical="center"' }, // input (text)
    { font: 5, fill: 4, border: 1, align: 'vertical="center"' }, // auto
    { font: 3, align: 'vertical="center"' }, // title
    { font: 4, align: 'vertical="center" wrapText="1"' }, // hint
    { align: wrapTop }, // body
    { font: 2, align: 'vertical="top"' }, // bold
    { font: 6, align: 'vertical="center"' }, // status
    { fill: 3, border: 1, numFmt: 1, align: center }, // inputNum
    { font: 5, fill: 4, border: 1, align: center }, // autoCenter
    { font: 2, fill: 4, border: 1, align: 'vertical="center"' }, // check
    { font: 2, fill: 8, border: 1, align: `${center} wrapText="1"` }, // headAuto
    { font: 4, fill: 5, border: 2, align: `${center} wrapText="1"` }, // headSlot
    { fill: 3, border: 1, align: 'vertical="center"' }, // legendInput
    { font: 5, fill: 4, border: 1, align: 'vertical="center"' }, // legendAuto
    { fill: 6, border: 1, align: 'vertical="center"' }, // legendBad
    { fill: 7, border: 1, align: 'vertical="center"' }, // legendNote
    { font: 8, align: 'horizontal="center" vertical="top"' }, // step
    { font: 8, align: 'vertical="center"' }, // section
    { font: 2, fill: 8, border: 1, align: 'vertical="center"' }, // tableHead
    { border: 1, align: 'vertical="center"' }, // tableCell
    { border: 1, align: center }, // tableNum
  ]
  const dxf = (color: string, bg: string) =>
    `<dxf><font><b/><color rgb="FF${color}"/></font><fill><patternFill patternType="solid"><bgColor rgb="FF${bg}"/></patternFill></fill></dxf>`
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    `<fonts count="${fonts.length}">${fonts.join('')}</fonts>`,
    `<fills count="${fills.length}">${fills.join('')}</fills>`,
    `<borders count="${borders.length}">${borders.join('')}</borders>`,
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>',
    `<cellXfs count="${xfs.length}">${xfs.map(xf).join('')}</cellXfs>`,
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>',
    `<dxfs count="3">${dxf('9B1C1C', 'FDE2E1')}${dxf('1E7B45', 'E3F6EA')}${dxf('7A4D00', 'FFEFC7')}</dxfs>`,
    '<tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/>',
    '</styleSheet>',
  ].join('')
}

function workbookXml(sheets: SheetSpec[], names: DefinedName[], activeTab: number): string {
  const list = sheets
    .map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}"${s.hidden ? ' state="hidden"' : ''} r:id="rId${i + 1}"/>`)
    .join('')
  const defined = names.length ? `<definedNames>${names.map((n) => `<definedName name="${n.name}">${esc(n.ref)}</definedName>`).join('')}</definedNames>` : ''
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    `<bookViews><workbookView xWindow="0" yWindow="0" windowWidth="28800" windowHeight="15000" activeTab="${activeTab}"/></bookViews>`,
    `<sheets>${list}</sheets>`,
    defined,
    '<calcPr calcId="191029" fullCalcOnLoad="1"/>',
    '</workbook>',
  ].join('')
}

// ---------------------------------------------------------------------------
// Zip
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

function crc32(data: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

async function deflate(data: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null
  try {
    const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate-raw'))
    return new Uint8Array(await new Response(stream).arrayBuffer())
  } catch {
    return null
  }
}

async function zip(files: Array<{ name: string; text: string }>): Promise<Blob> {
  const enc = new TextEncoder()
  const parts: BlobPart[] = []
  const central: Uint8Array[] = []
  let offset = 0
  // 1980-01-01 00:00, the zip epoch; Excel does not care.
  const dosTime = 0
  const dosDate = (0 << 9) | (1 << 5) | 1
  for (const f of files) {
    const name = enc.encode(f.name)
    const raw = enc.encode(f.text)
    const crc = crc32(raw)
    const packed = await deflate(raw)
    const method = packed ? 8 : 0
    const body = packed ?? raw
    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true)
    local.setUint16(4, 20, true)
    local.setUint16(6, 0x0800, true) // names are UTF-8
    local.setUint16(8, method, true)
    local.setUint16(10, dosTime, true)
    local.setUint16(12, dosDate, true)
    local.setUint32(14, crc, true)
    local.setUint32(18, body.length, true)
    local.setUint32(22, raw.length, true)
    local.setUint16(26, name.length, true)
    local.setUint16(28, 0, true)
    parts.push(local.buffer, name as BlobPart, body as BlobPart)

    const c = new DataView(new ArrayBuffer(46))
    c.setUint32(0, 0x02014b50, true)
    c.setUint16(4, 20, true)
    c.setUint16(6, 20, true)
    c.setUint16(8, 0x0800, true)
    c.setUint16(10, method, true)
    c.setUint16(12, dosTime, true)
    c.setUint16(14, dosDate, true)
    c.setUint32(16, crc, true)
    c.setUint32(20, body.length, true)
    c.setUint32(24, raw.length, true)
    c.setUint16(28, name.length, true)
    c.setUint32(42, offset, true)
    const entry = new Uint8Array(46 + name.length)
    entry.set(new Uint8Array(c.buffer), 0)
    entry.set(name, 46)
    central.push(entry)
    offset += 30 + name.length + body.length
  }
  const centralSize = central.reduce((n, e) => n + e.length, 0)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, files.length, true)
  end.setUint16(10, files.length, true)
  end.setUint32(12, centralSize, true)
  end.setUint32(16, offset, true)
  return new Blob([...parts, ...(central as BlobPart[]), end.buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}

/** The whole workbook as an .xlsx file. `activeTab` = the sheet that opens first. */
export async function buildXlsx(sheets: SheetSpec[], names: DefinedName[], activeTab = 0): Promise<Blob> {
  const files: Array<{ name: string; text: string }> = []
  const overrides = sheets
    .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
    .join('')
  files.push({
    name: '[Content_Types].xml',
    text:
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      overrides +
      '</Types>',
  })
  files.push({
    name: '_rels/.rels',
    text:
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
  })
  files.push({ name: 'xl/workbook.xml', text: workbookXml(sheets, names, activeTab) })
  files.push({
    name: 'xl/_rels/workbook.xml.rels',
    text:
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      sheets
        .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
        .join('') +
      `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      '</Relationships>',
  })
  files.push({ name: 'xl/styles.xml', text: stylesXml() })
  sheets.forEach((sh, i) => files.push({ name: `xl/worksheets/sheet${i + 1}.xml`, text: sheetXml(sh, i === activeTab) }))
  return zip(files)
}
