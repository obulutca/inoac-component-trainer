/**
 * The Excel data-entry workbook: one sheet per kind of record (Customers, Programs, Components…),
 * one sheet per link with a quantity (Components per program), a "Start here" sheet with the steps and
 * a live status, and a hidden Lists sheet for the drop-downs. Built from the current structure, so a new
 * kind or field added in Settings shows up by itself, and filled with the current data so people pick
 * existing programs and parts from the lists.
 */
import { byName, displayName } from './names'
import type { EntityType, FieldDef, Item, Link, RelationType } from './types'
import { buildXlsx, colName, DXF, S, sheetRef, type Cell, type Conditional, type DefinedName, type SheetSpec, type Validation } from './xlsxWrite'

export interface StructureLike {
  types: EntityType[]
  fields: FieldDef[]
  relations: RelationType[]
}

export interface ParentCol {
  rel: RelationType
  parent: EntityType
}

export interface TypeSheet {
  kind: 'type'
  name: string
  type: EntityType
  fields: FieldDef[]
  /** Links without a quantity where this kind is the child: one column, e.g. "Customer" on Programs. */
  parents: ParentCol[]
}

export interface LinkSheet {
  kind: 'link'
  name: string
  rel: RelationType
  parent: EntityType
  child: EntityType
}

export type SheetModel = TypeSheet | LinkSheet

export const START_SHEET = 'Start here'
export const LISTS_SHEET = 'Lists'
/** Row 1 = a one-line hint, row 2 = headings, data from row 3. */
export const HEAD_ROW = 2
export const FIRST_ROW = 3
export const CHECK_HEADER = 'Check'
export const QTY_HEADER = 'Quantity'

export function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9ğüşöçıİ]/gi, '')
}

function sheetName(wanted: string, taken: Set<string>): string {
  const base = wanted.replace(/[[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31) || 'Sheet'
  let name = base
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base.slice(0, 28)} ${n}`
  taken.add(name.toLowerCase())
  return name
}

/** Parents before children, so people fill the sheets in the order they appear. */
function ordered(types: EntityType[], relations: RelationType[]): EntityType[] {
  const left = [...types].sort((a, b) => a.sort - b.sort)
  const out: EntityType[] = []
  while (left.length) {
    const i = left.findIndex((t) => !relations.some((r) => r.child_type_id === t.id && left.some((o) => o.id === r.parent_type_id && o.id !== t.id)))
    out.push(...left.splice(i < 0 ? 0 : i, 1))
  }
  return out
}

export function workbookModel(s: StructureLike): SheetModel[] {
  const taken = new Set([START_SHEET.toLowerCase(), LISTS_SHEET.toLowerCase()])
  const byId = new Map(s.types.map((t) => [t.id, t]))
  const sheets: SheetModel[] = ordered(s.types, s.relations).map((type) => ({
    kind: 'type',
    name: sheetName(type.label_plural, taken),
    type,
    fields: s.fields.filter((f) => f.entity_type_id === type.id).sort((a, b) => a.sort - b.sort),
    parents: s.relations
      .filter((r) => r.child_type_id === type.id && !r.has_qty && byId.has(r.parent_type_id))
      .map((rel) => ({ rel, parent: byId.get(rel.parent_type_id)! })),
  }))
  for (const rel of s.relations.filter((r) => r.has_qty)) {
    const parent = byId.get(rel.parent_type_id)
    const child = byId.get(rel.child_type_id)
    if (parent && child) sheets.push({ kind: 'link', name: sheetName(`${child.label_plural} per ${parent.label.toLowerCase()}`, taken), rel, parent, child })
  }
  return sheets
}

// ---------------------------------------------------------------------------
// Column layout (shared by the writer and the reader)
// ---------------------------------------------------------------------------

export interface TypeLayout {
  name: number
  code: number
  parents: Array<ParentCol & { col: number }>
  fields: Array<{ field: FieldDef; col: number }>
  lastInput: number
  counts: Array<{ col: number; header: string }>
  /** First of the blue "new column" cells. */
  slots: number
}

export function typeLayout(sh: TypeSheet, model: SheetModel[]): TypeLayout {
  let c = 3
  const parents = sh.parents.map((p) => ({ ...p, col: c++ }))
  const fields = sh.fields.map((field) => ({ field, col: c++ }))
  const lastInput = c - 1
  const counts = countColumns(sh, model).map((x) => ({ col: c++, header: x.header }))
  return { name: 1, code: 2, parents, fields, lastInput, counts, slots: c }
}

export interface LinkLayout {
  parent: number
  child: number
  qty: number
  lastInput: number
  lookups: Array<{ col: number; header: string; source: 'code' | FieldDef }>
}

export function linkLayout(sh: LinkSheet, s: StructureLike): LinkLayout {
  const choice = s.fields.filter((f) => f.entity_type_id === sh.child.id && f.kind === 'choice').slice(0, 2)
  const lookups: LinkLayout['lookups'] = [{ col: 4, header: sh.child.code_label, source: 'code' }]
  choice.forEach((f, i) => lookups.push({ col: 5 + i, header: f.label, source: f }))
  return { parent: 1, child: 2, qty: 3, lastInput: 3, lookups }
}

interface CountSpec {
  header: string
  /** Sheet and column to count matches of this row's name in. */
  sheet: SheetModel
  col: number
  note: string
}

function countColumns(sh: TypeSheet, model: SheetModel[]): CountSpec[] {
  const out: CountSpec[] = []
  for (const other of model) {
    if (other.kind === 'link' && other.parent.id === sh.type.id)
      out.push({ header: `${other.child.label_plural} (count)`, sheet: other, col: 1, note: `• No ${other.child.label_plural.toLowerCase()} yet` })
    if (other.kind === 'link' && other.child.id === sh.type.id)
      out.push({ header: `On ${other.parent.label_plural.toLowerCase()} (count)`, sheet: other, col: 2, note: `• Not on any ${other.parent.label.toLowerCase()} yet` })
    if (other.kind === 'type') {
      let col = 3
      for (const p of other.parents) {
        if (p.parent.id === sh.type.id) out.push({ header: `${other.type.label_plural} (count)`, sheet: other, col, note: '' })
        col++
      }
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

export interface WorkbookData {
  items: Item[]
  links: Link[]
}

const text = (v: unknown) => (v === true ? 'Yes' : v === false ? 'No' : v === undefined || v === null ? '' : String(v))

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`
}

export async function buildWorkbook(s: StructureLike, data: WorkbookData, today = new Date()): Promise<Blob> {
  const model = workbookModel(s)
  const items = data.items.filter((i) => !i.is_sample).sort(byName)
  const itemById = new Map(items.map((i) => [i.id, i]))
  const links = data.links.filter((l) => itemById.has(l.parent_id) && itemById.has(l.child_id))

  // How many rows each sheet gets (room to grow), decided first because formulas point across sheets.
  const size = new Map<SheetModel, number>()
  const rowsOf = new Map<SheetModel, number>()
  for (const sh of model) {
    const n = sh.kind === 'type' ? items.filter((i) => i.type_id === sh.type.id).length : links.filter((l) => l.relation_type_id === sh.rel.id).length
    rowsOf.set(sh, n)
    size.set(sh, sh.kind === 'type' ? Math.max(1000, n + 300) : Math.max(2000, n + 1000))
  }
  const last = (sh: SheetModel) => FIRST_ROW + size.get(sh)! - 1
  const range = (sh: SheetModel, col: number) => `${sheetRef(sh.name)}!$${colName(col)}$${FIRST_ROW}:$${colName(col)}$${last(sh)}`
  const typeSheet = (typeId: string) => model.find((m): m is TypeSheet => m.kind === 'type' && m.type.id === typeId)!

  // Named lists for the drop-downs.
  const names: DefinedName[] = []
  const nameList = new Map<string, string>() // typeId -> defined name
  model.forEach((sh, i) => {
    if (sh.kind !== 'type') return
    const n = `Names_${i + 1}`
    const first = `${sheetRef(sh.name)}!$B$${FIRST_ROW}`
    names.push({ name: n, ref: `OFFSET(${first},0,0,MAX(1,COUNTA(${range(sh, 1)})),1)` })
    nameList.set(sh.type.id, n)
  })
  const choiceFields = s.fields.filter((f) => f.kind === 'choice' && model.some((m) => m.kind === 'type' && m.type.id === f.entity_type_id))
  const choiceList = new Map<string, string>()
  const listsSheet: SheetSpec = { name: LISTS_SHEET, hidden: true, cols: [], rows: [[]] }
  choiceFields.forEach((f, i) => {
    const type = s.types.find((t) => t.id === f.entity_type_id)!
    listsSheet.cols.push({ width: 22 })
    listsSheet.rows[0]![i] = { v: `${type.label}: ${f.label}`, s: S.bold }
    f.options.forEach((o, r) => {
      listsSheet.rows[r + 1] ??= []
      listsSheet.rows[r + 1]![i] = { v: o }
    })
    const n = `Choices_${i + 1}`
    names.push({ name: n, ref: `OFFSET(${LISTS_SHEET}!$${colName(i)}$2,0,0,MAX(1,COUNTA(${LISTS_SHEET}!$${colName(i)}$2:$${colName(i)}$500)),1)` })
    choiceList.set(f.id, n)
  })

  const specs: SheetSpec[] = []
  for (const sh of model) {
    specs.push(sh.kind === 'type' ? typeSheetSpec(sh) : linkSheetSpec(sh))
  }

  function checkCF(n: number): Conditional[] {
    const sq = `A${FIRST_ROW}:A${n}`
    return [
      { sqref: sq, formula: `LEFT($A${FIRST_ROW},1)="⚠"`, dxf: DXF.bad },
      { sqref: sq, formula: `LEFT($A${FIRST_ROW},1)="✓"`, dxf: DXF.good },
      { sqref: sq, formula: `LEFT($A${FIRST_ROW},1)="•"`, dxf: DXF.note },
    ]
  }

  function ifChain(conds: Array<[string, string]>, end: string): string {
    return conds.reduceRight((acc, [c, msg]) => `IF(${c},"${msg}",${acc})`, `"${end}"`)
  }

  function typeSheetSpec(sh: TypeSheet): SheetSpec {
    const L = typeLayout(sh, model)
    const N = last(sh)
    const counts = countColumns(sh, model)
    const width = L.slots + 3
    const rows: SheetSpec['rows'] = []
    const T = sh.type
    const lower = T.label.toLowerCase()

    rows[0] = [
      {
        v: `One row per ${lower}. Only the name is required; leave the rest empty if you do not know it. Yellow = you type. Grey = fills in by itself. A new column? Type its heading in a blue cell on row ${HEAD_ROW}.`,
        s: S.hint,
      },
    ]
    const head: Array<Cell | null> = []
    head[0] = { v: CHECK_HEADER, s: S.headAuto }
    head[L.name] = { v: 'Name', s: S.head }
    head[L.code] = { v: T.code_label, s: S.head }
    L.parents.forEach((p) => (head[p.col] = { v: p.parent.label, s: S.head }))
    L.fields.forEach((f) => (head[f.col] = { v: f.field.label, s: S.head }))
    L.counts.forEach((c) => (head[c.col] = { v: c.header, s: S.headAuto }))
    for (let i = 0; i < 3; i++) head[L.slots + i] = { s: S.headSlot }
    rows[1] = head

    const mine = items.filter((i) => i.type_id === T.id)
    const parentNames = (child: Item, rel: RelationType) =>
      links
        .filter((l) => l.relation_type_id === rel.id && l.child_id === child.id)
        .map((l) => itemById.get(l.parent_id))
        .filter((p): p is Item => !!p)
        .map(displayName)
        .sort()
        .join('; ')

    for (let r = FIRST_ROW; r <= N; r++) {
      const row: Array<Cell | null> = []
      const it = mine[r - FIRST_ROW]
      if (it) {
        row[L.name] = { v: displayName(it), s: S.input }
        if (it.code) row[L.code] = { v: it.code, s: S.input }
        L.parents.forEach((p) => {
          const v = parentNames(it, p.rel)
          if (v) row[p.col] = { v, s: S.input }
        })
        L.fields.forEach((f) => {
          const v = text(it.data[f.field.key])
          if (v) row[f.col] = { v, s: S.input }
        })
      }
      // Counts
      counts.forEach((c, i) => {
        const col = L.counts[i].col
        row[col] = { f: `IF($B${r}="","",COUNTIF(${range(c.sheet, c.col)},$B${r}))`, s: S.autoCenter }
      })
      // Check
      const conds: Array<[string, string]> = [
        [`$B${r}=""`, '⚠ Name is missing'],
        [`COUNTIF($B$${FIRST_ROW}:$B$${N},$B${r})>1`, '⚠ Same name twice on this sheet'],
        [`AND($C${r}<>"",COUNTIF($C$${FIRST_ROW}:$C$${N},$C${r})>1)`, `⚠ Same ${T.code_label.toLowerCase()} twice`],
      ]
      for (const p of L.parents) {
        const ps = typeSheet(p.parent.id)
        const c = colName(p.col)
        conds.push([
          `AND($${c}${r}<>"",ISERROR(FIND(";",$${c}${r})),COUNTIF(${range(ps, 1)},$${c}${r})=0)`,
          `⚠ ${p.parent.label} not on the ${ps.name} sheet`,
        ])
      }
      counts.forEach((c, i) => {
        if (c.note) conds.push([`$${colName(L.counts[i].col)}${r}=0`, c.note])
      })
      row[0] = { f: `IF(COUNTA($B${r}:$${colName(L.lastInput)}${r})=0,"",${ifChain(conds, '✓')})`, s: S.check }
      rows[r - 1] = row
    }

    const validations: Validation[] = [
      {
        sqref: `B${FIRST_ROW}:B${N}`,
        type: 'any',
        promptTitle: 'Name (required)',
        prompt: T.key === 'component' ? 'e.g. W-clip 18 mm gray. Each name only once.' : 'Each name only once.',
      },
      {
        sqref: `${colName(L.slots)}${HEAD_ROW}:${colName(L.slots + 2)}${HEAD_ROW}`,
        type: 'any',
        promptTitle: 'New column',
        prompt: 'Type a heading here (e.g. Color) and fill the cells below. The app asks to add it when you upload.',
      },
    ]
    for (const p of L.parents) {
      const c = colName(p.col)
      validations.push({
        sqref: `${c}${FIRST_ROW}:${c}${N}`,
        type: 'list',
        formula1: nameList.get(p.parent.id)!,
        errorStyle: 'warning',
        errorTitle: `Not a known ${p.parent.label.toLowerCase()}`,
        error: `Pick a ${p.parent.label.toLowerCase()} from the list. More than one? Separate them with ; (e.g. A; B) and click Yes. A new one? Add it on the ${typeSheet(p.parent.id).name} sheet first.`,
      })
    }
    for (const f of L.fields) {
      const c = colName(f.col)
      if (f.field.kind === 'choice' && choiceList.has(f.field.id))
        validations.push({
          sqref: `${c}${FIRST_ROW}:${c}${N}`,
          type: 'list',
          formula1: choiceList.get(f.field.id)!,
          errorStyle: 'warning',
          errorTitle: 'Not in the list',
          error: 'This is not one of the choices. Click Yes to keep it: the app will offer to add it as a new choice.',
        })
      if (f.field.kind === 'yesno')
        validations.push({ sqref: `${c}${FIRST_ROW}:${c}${N}`, type: 'list', formula1: '"Yes,No"', errorStyle: 'stop', errorTitle: 'Yes or No', error: 'Pick Yes or No.' })
    }

    const cols: SheetSpec['cols'] = []
    for (let i = 0; i < width; i++) {
      if (i === 0) cols.push({ width: 30, style: S.check })
      else if (i === L.name) cols.push({ width: 30, style: S.input })
      else if (i <= L.lastInput) cols.push({ width: i === L.code ? 18 : 16, style: S.input })
      else if (L.counts.some((c) => c.col === i)) cols.push({ width: 14, style: S.autoCenter })
      else cols.push({ width: 16 })
    }

    return {
      name: sh.name,
      tabColor: '1F6FD6',
      cols,
      rows,
      heights: { 1: 32, 2: 34 },
      freezeRows: HEAD_ROW,
      merges: [`A1:${colName(width - 1)}1`],
      validations,
      conditional: [
        ...checkCF(N),
        { sqref: `B${FIRST_ROW}:B${N}`, formula: `AND($B${FIRST_ROW}<>"",COUNTIF($B$${FIRST_ROW}:$B$${N},$B${FIRST_ROW})>1)`, dxf: DXF.bad },
      ],
      active: `B${FIRST_ROW + mine.length}`,
    }
  }

  function linkSheetSpec(sh: LinkSheet): SheetSpec {
    const L = linkLayout(sh, s)
    const N = last(sh)
    const P = typeSheet(sh.parent.id)
    const C = typeSheet(sh.child.id)
    const CL = typeLayout(C, model)
    const pl = sh.parent.label.toLowerCase()
    const cl = sh.child.label.toLowerCase()
    const rows: SheetSpec['rows'] = []
    rows[0] = [
      {
        v: `One row = one ${cl} on one ${pl}. Pick the ${pl} and the ${cl} from the lists, then type how many. The same ${cl} on 3 ${sh.parent.label_plural.toLowerCase()} = 3 rows.`,
        s: S.hint,
      },
    ]
    const head: Array<Cell | null> = []
    head[0] = { v: CHECK_HEADER, s: S.headAuto }
    head[L.parent] = { v: sh.parent.label, s: S.head }
    head[L.child] = { v: sh.child.label, s: S.head }
    head[L.qty] = { v: QTY_HEADER, s: S.head }
    L.lookups.forEach((x) => (head[x.col] = { v: x.header, s: S.headAuto }))
    rows[1] = head

    const mine = links
      .filter((l) => l.relation_type_id === sh.rel.id)
      .map((l) => ({ l, p: itemById.get(l.parent_id)!, c: itemById.get(l.child_id)! }))
      .sort((a, b) => byName(a.p, b.p) || byName(a.c, b.c))

    for (let r = FIRST_ROW; r <= N; r++) {
      const row: Array<Cell | null> = []
      const x = mine[r - FIRST_ROW]
      if (x) {
        row[L.parent] = { v: displayName(x.p), s: S.input }
        row[L.child] = { v: displayName(x.c), s: S.input }
        if (x.l.qty !== null) row[L.qty] = { v: x.l.qty, s: S.inputNum }
      }
      for (const lk of L.lookups) {
        const srcCol = lk.source === 'code' ? CL.code : CL.fields.find((f) => f.field.id === (lk.source as FieldDef).id)?.col
        if (srcCol === undefined) continue
        row[lk.col] = {
          f: `IF($C${r}="","",IFERROR(INDEX(${range(C, srcCol)},MATCH($C${r},${range(C, 1)},0))&"",""))`,
          s: S.auto,
        }
      }
      const conds: Array<[string, string]> = [
        [`$B${r}=""`, `⚠ Pick a ${pl}`],
        [`$C${r}=""`, `⚠ Pick a ${cl}`],
        [`COUNTIF(${range(P, 1)},$B${r})=0`, `⚠ ${sh.parent.label} not on the ${P.name} sheet`],
        [`COUNTIF(${range(C, 1)},$C${r})=0`, `⚠ ${sh.child.label} not on the ${C.name} sheet`],
        [`COUNTIFS($B$${FIRST_ROW}:$B$${N},$B${r},$C$${FIRST_ROW}:$C$${N},$C${r})>1`, '⚠ Same pair twice'],
        [`$D${r}=""`, '• Quantity missing'],
      ]
      row[0] = { f: `IF(COUNTA($B${r}:$D${r})=0,"",${ifChain(conds, '✓')})`, s: S.check }
      rows[r - 1] = row
    }

    const validations: Validation[] = [
      {
        sqref: `B${FIRST_ROW}:B${N}`,
        type: 'list',
        formula1: nameList.get(sh.parent.id)!,
        errorStyle: 'stop',
        errorTitle: `Not a known ${pl}`,
        error: `Pick a ${pl} from the list. A new one? Add it on the ${P.name} sheet first.`,
      },
      {
        sqref: `C${FIRST_ROW}:C${N}`,
        type: 'list',
        formula1: nameList.get(sh.child.id)!,
        errorStyle: 'stop',
        errorTitle: `Not a known ${cl}`,
        error: `Pick a ${cl} from the list. A new one? Add it on the ${C.name} sheet first.`,
      },
      {
        sqref: `D${FIRST_ROW}:D${N}`,
        type: 'whole',
        operator: 'greaterThanOrEqual',
        formula1: '1',
        errorStyle: 'stop',
        errorTitle: 'Whole number',
        error: 'Type how many: a whole number, 1 or more.',
      },
    ]

    const cols: SheetSpec['cols'] = [
      { width: 30, style: S.check },
      { width: 26, style: S.input },
      { width: 30, style: S.input },
      { width: 11, style: S.inputNum },
      ...L.lookups.map(() => ({ width: 16, style: S.auto })),
    ]
    return {
      name: sh.name,
      tabColor: 'F2A900',
      cols,
      rows,
      heights: { 1: 32, 2: 34 },
      freezeRows: HEAD_ROW,
      merges: [`A1:${colName(cols.length - 1)}1`],
      validations,
      conditional: checkCF(N),
      active: `B${FIRST_ROW + mine.length}`,
    }
  }

  // ---- Start here ----
  const start: SheetSpec = {
    name: START_SHEET,
    tabColor: '0D8A57',
    cols: [{ width: 2 }, { width: 7 }, { width: 30 }, { width: 12 }, { width: 12 }, { width: 12 }, { width: 44 }],
    rows: [],
    heights: {},
    merges: [],
    conditional: [],
  }
  let r = 0
  const put = (row: number, cells: Array<Cell | null>, height?: number) => {
    start.rows[row - 1] = cells
    if (height) start.heights![row] = height
  }
  const para = (row: number, col: number, v: string, style: (typeof S)[keyof typeof S] = S.body) => {
    const cells: Array<Cell | null> = []
    cells[col] = { v, s: style }
    start.merges!.push(`${colName(col)}${row}:G${row}`)
    const lines = Math.max(1, Math.ceil(v.length / (col === 1 ? 100 : 90)))
    put(row, cells, lines > 1 ? lines * 15 + 6 : undefined)
    return cells
  }

  const typeSheets = model.filter((m): m is TypeSheet => m.kind === 'type')
  const linkSheets = model.filter((m): m is LinkSheet => m.kind === 'link')
  const counts = typeSheets.map((t) => plural(rowsOf.get(t)!, t.type.label.toLowerCase(), t.type.label_plural.toLowerCase()))

  r = 1
  para(r, 1, 'Component Trainer: data entry', S.title)
  start.heights![r] = 34
  r = 2
  para(r, 1, `File made ${today.toISOString().slice(0, 10)}. Already in the app: ${counts.join(', ') || 'nothing yet'}.`, S.hint)

  const prob = model.map((m) => `COUNTIF(${sheetRef(m.name)}!$A$${FIRST_ROW}:$A$${last(m)},"⚠*")`).join('+')
  const notes = model.map((m) => `COUNTIF(${sheetRef(m.name)}!$A$${FIRST_ROW}:$A$${last(m)},"•*")`).join('+')
  r = 4
  para(r, 1, 'Status', S.section)
  r = 5
  const statusRow = r
  put(r, [null, { f: `IF(${prob}=0,"✓ Ready to upload","⚠ "&(${prob})&" problem"&IF(${prob}=1,"","s")&": fix the rows marked ⚠ in the Check column")`, s: S.status }], 28)
  start.merges!.push(`B${r}:G${r}`)
  start.conditional!.push(
    { sqref: `B${statusRow}`, formula: `LEFT($B$${statusRow},1)="⚠"`, dxf: DXF.bad },
    { sqref: `B${statusRow}`, formula: `LEFT($B$${statusRow},1)="✓"`, dxf: DXF.good },
  )
  r = 6
  put(r, [null, { f: `IF(${notes}=0,"","• "&(${notes})&" note"&IF(${notes}=1,"","s")&": fine to upload, but worth a look.")`, s: S.hint }])
  start.merges!.push(`B${r}:G${r}`)

  r = 8
  para(r, 1, "What's in this file", S.section)
  r = 9
  put(r, [null, null, { v: 'Sheet', s: S.tableHead }, { v: 'Rows', s: S.tableHead }, { v: 'Problems', s: S.tableHead }, { v: 'Notes', s: S.tableHead }])
  for (const m of model) {
    r++
    const A = `${sheetRef(m.name)}!$A$${FIRST_ROW}:$A$${last(m)}`
    put(r, [
      null,
      null,
      { v: m.name, s: S.tableCell },
      { f: `COUNTA(${sheetRef(m.name)}!$B$${FIRST_ROW}:$B$${last(m)})`, s: S.tableNum },
      { f: `COUNTIF(${A},"⚠*")`, s: S.tableNum },
      { f: `COUNTIF(${A},"•*")`, s: S.tableNum },
    ])
    start.conditional!.push({ sqref: `E${r}`, formula: `$E$${r}>0`, dxf: DXF.bad })
  }

  r += 2
  para(r, 1, 'How to fill it in', S.section)
  let step = 0
  const stepRow = (v: string) => {
    r++
    step++
    const cells = para(r, 2, v)
    cells[1] = { v: step, s: S.step }
  }
  for (const t of typeSheets) {
    const L = t.type.label.toLowerCase()
    const used = linkSheets.find((l) => l.child.id === t.type.id)
    let v = `${t.name}: one row per ${L}. Only the name is required, and each name only once`
    if (t.type.key === 'component') v += ' (make it clear, e.g. "W-clip 18 mm gray")'
    v += `. Add the ${t.type.code_label.toLowerCase()} if you know it.`
    if (used) v += ` Type each ${L} once, even if many ${used.parent.label_plural.toLowerCase()} use it.`
    for (const p of t.parents) v += ` Pick its ${p.parent.label.toLowerCase()} from the list.`
    stepRow(v)
  }
  for (const l of linkSheets) {
    const pl = l.parent.label.toLowerCase()
    const cl = l.child.label.toLowerCase()
    stepRow(
      `${l.name}: one row for each ${cl} on each ${pl}. Pick the ${pl}, pick the ${cl}, type how many. The grey columns show the ${l.child.code_label.toLowerCase()} so you can see it is the right one.`,
    )
  }
  stepRow('Look at Status above. When it says "Ready to upload", save the file (keep it as .xlsx).')
  stepRow('In the app: Import > Upload the filled-in file. Check the preview, then press Import. Nothing changes in the app before that.')
  stepRow('Photos are added afterwards in the app, with the phone camera.')

  r += 2
  para(r, 1, 'Colours', S.section)
  const legend = (style: (typeof S)[keyof typeof S], label: string) => {
    r++
    const cells = para(r, 2, label)
    cells[1] = { v: '', s: style }
  }
  legend(S.legendInput, 'Yellow: you type here.')
  legend(S.legendAuto, 'Grey: fills in by itself. Do not type here.')
  legend(S.legendBad, 'Red: a problem. The Check column (first column) says what is wrong.')
  legend(S.legendNote, 'Orange: a note. Fine to upload, but worth a look.')

  r += 2
  para(r, 1, 'Good to know', S.section)
  const tips = [
    'An empty cell leaves that detail as it is in the app. Deleting a row here does not delete anything in the app.',
    'Need another detail, like Color? Type a heading in a blue cell on row 2 of that sheet and fill the cells below it. When you upload, the app asks to add it as a new column (admin only).',
    'A type that is not in the list? Type it; Excel warns you, click Yes. The app offers to add it as a new choice.',
    'Please do not rename the sheets or the headings: the app finds the data by them.',
    'Need a whole new kind of thing, like Fixture? An admin adds it in the app (Settings > Structure). Then download a new file.',
  ]
  for (const t of tips) {
    r++
    const cells = para(r, 2, t)
    cells[1] = { v: '•', s: S.step }
  }

  const sheets = [start, ...specs, listsSheet]
  if (!choiceFields.length) listsSheet.rows = [[{ v: '' }]]
  return buildXlsx(sheets, names, 0)
}

export function workbookFileName(today = new Date()): string {
  return `component-trainer-data-${today.toISOString().slice(0, 10)}.xlsx`
}
