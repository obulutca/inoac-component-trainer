/**
 * Turns spreadsheet rows into an import plan for one relation (default: Program -> Component):
 * which column is which, what each row will do, and which rows have problems.
 */
import type { ImportRecord, ImportRow } from './data'
import type { Rows } from './sheet'
import type { EntityType, FieldDef, Item, Link, RelationType } from './types'

export type ColumnKey = string // 'p.code' | 'p.name' | 'p.f.<key>' | 'c.code' | 'c.name' | 'c.f.<key>' | 'qty'

export interface Column {
  key: ColumnKey
  header: string
  aliases: string[]
  field?: FieldDef
  side?: 'p' | 'c'
}

export interface PlannedRow {
  line: number
  parentCode: string
  childCode: string
  qty: number | null
  row: ImportRow | null
  problems: string[]
  warnings: string[]
  newParent: boolean
  newChild: boolean
  newLink: boolean
  qtyChange: { from: number | null; to: number } | null
}

export interface Plan {
  columns: Column[]
  /** Spreadsheet column index for each of our columns (missing = not found). */
  mapping: Partial<Record<ColumnKey, number>>
  usedHeader: boolean
  unknownHeaders: string[]
  rows: PlannedRow[]
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9ğüşöçıİ]/gi, '')

export function columnsFor(rel: RelationType, types: EntityType[], fields: FieldDef[]): Column[] {
  const P = types.find((t) => t.id === rel.parent_type_id)!
  const C = types.find((t) => t.id === rel.child_type_id)!
  const pf = fields.filter((f) => f.entity_type_id === P.id)
  const cf = fields.filter((f) => f.entity_type_id === C.id)
  const fieldLabels = [...pf, ...cf].map((f) => norm(f.label))
  const unique = (f: FieldDef) => fieldLabels.filter((l) => l === norm(f.label)).length === 1

  const cols: Column[] = [
    {
      key: 'p.code',
      header: P.code_label,
      aliases: [P.code_label, `${P.label} code`, `${P.label} no`, `${P.label} number`, P.label],
    },
    { key: 'p.name', header: `${P.label} name`, aliases: [`${P.label} name`, `${P.label} description`] },
    ...pf.map((f) => ({
      key: `p.f.${f.key}`,
      header: `${P.label} ${f.label}`,
      aliases: [`${P.label} ${f.label}`, ...(unique(f) ? [f.label] : [])],
      field: f,
      side: 'p' as const,
    })),
    {
      key: 'c.code',
      header: C.code_label,
      aliases: [C.code_label, `${C.label} code`, `${C.label} no`, `${C.label} number`, 'part number', 'part no', 'pn', C.label],
    },
    {
      key: 'c.name',
      header: `${C.label} name`,
      aliases: [`${C.label} name`, `${C.label} description`, 'part name', 'description', 'name'],
    },
    ...cf.map((f) => ({
      key: `c.f.${f.key}`,
      header: `${C.label} ${f.label}`,
      aliases: [`${C.label} ${f.label}`, ...(unique(f) ? [f.label] : [])],
      field: f,
      side: 'c' as const,
    })),
  ]
  if (rel.has_qty) cols.push({ key: 'qty', header: 'Quantity', aliases: ['quantity', 'qty', 'pcs', 'pieces', 'adet', 'count'] })
  return cols
}

/** Finds our columns in the first row; without a recognisable header the template order is assumed. */
function mapColumns(columns: Column[], first: string[], width: number): { mapping: Plan['mapping']; usedHeader: boolean; unknown: string[] } {
  const mapping: Plan['mapping'] = {}
  const taken = new Set<number>()
  // Exact header text first, then the looser aliases.
  for (const pass of [0, 1]) {
    for (const col of columns) {
      if (mapping[col.key] !== undefined) continue
      const wanted = pass === 0 ? [norm(col.header)] : col.aliases.map(norm)
      const idx = first.findIndex((h, i) => !taken.has(i) && wanted.includes(norm(h)))
      if (idx >= 0) {
        mapping[col.key] = idx
        taken.add(idx)
      }
    }
  }
  if (Object.keys(mapping).length >= 2 && mapping['p.code'] !== undefined) {
    const unknown = first.filter((h, i) => h && !taken.has(i))
    return { mapping, usedHeader: true, unknown }
  }
  // No header: a narrow sheet is "program, part[, quantity]"; a wide one follows the template.
  const positional: Plan['mapping'] = {}
  const hasQty = columns.some((c) => c.key === 'qty')
  const order = width <= (hasQty ? 3 : 2) ? ['p.code', 'c.code', ...(hasQty ? ['qty'] : [])] : columns.map((c) => c.key)
  order.slice(0, Math.max(width, 1)).forEach((k, i) => (positional[k] = i))
  return { mapping: positional, usedHeader: false, unknown: [] }
}

const YES = ['yes', 'y', 'true', '1', 'evet', 'x']
const NO = ['no', 'n', 'false', '0', 'hayır', 'hayir']

function fieldValue(f: FieldDef, raw: string, warn: (m: string) => void): unknown {
  if (raw === '') return undefined
  if (f.kind === 'choice') {
    const hit = f.options.find((o) => o.toLowerCase() === raw.toLowerCase())
    if (!hit) warn(`${f.label} "${raw}" is not one of: ${f.options.join(', ')}. Left empty.`)
    return hit
  }
  if (f.kind === 'yesno') {
    const v = raw.toLowerCase()
    if (YES.includes(v)) return true
    if (NO.includes(v)) return false
    warn(`${f.label} "${raw}" should be Yes or No. Left empty.`)
    return undefined
  }
  if (f.kind === 'number') {
    const n = Number(raw.replace(',', '.'))
    if (Number.isNaN(n)) {
      warn(`${f.label} "${raw}" is not a number. Left empty.`)
      return undefined
    }
    return n
  }
  return raw
}

export function buildPlan(
  sheet: Rows,
  rel: RelationType,
  types: EntityType[],
  fields: FieldDef[],
  items: Item[],
  links: Link[],
): Plan {
  const columns = columnsFor(rel, types, fields)
  const width = Math.max(0, ...sheet.map((r) => r.length))
  const { mapping, usedHeader, unknown } = sheet.length ? mapColumns(columns, sheet[0], width) : { mapping: {}, usedHeader: false, unknown: [] }
  const body = usedHeader ? sheet.slice(1) : sheet
  const firstLine = usedHeader ? 2 : 1

  const key = (typeId: string, code: string) => `${typeId}|${code.trim().toLowerCase()}`
  const existing = new Map(items.map((i) => [key(i.type_id, i.code ?? ''), i]))
  const linkOf = new Map(
    links.filter((l) => l.relation_type_id === rel.id).map((l) => [`${l.parent_id}|${l.child_id}`, l]),
  )
  const seenParents = new Set<string>()
  const seenChildren = new Set<string>()
  const lastLineOfPair = new Map<string, number>()

  const cell = (r: string[], k: ColumnKey) => {
    const i = mapping[k]
    return i === undefined ? '' : (r[i] ?? '').trim()
  }

  body.forEach((r, i) => {
    const pc = cell(r, 'p.code').toLowerCase()
    const cc = cell(r, 'c.code').toLowerCase()
    if (pc && cc) lastLineOfPair.set(`${pc}|${cc}`, firstLine + i)
  })

  const rows: PlannedRow[] = body.map((r, i) => {
    const line = firstLine + i
    const problems: string[] = []
    const warnings: string[] = []
    const warn = (m: string) => warnings.push(m)

    const record = (side: 'p' | 'c'): ImportRecord | null => {
      const code = cell(r, `${side}.code`)
      const name = cell(r, `${side}.name`)
      const data: Record<string, unknown> = {}
      for (const col of columns.filter((c) => c.side === side && c.field)) {
        const v = fieldValue(col.field!, cell(r, col.key), warn)
        if (v !== undefined) data[col.field!.key] = v
      }
      if (!code) return null
      return { code, ...(name ? { name } : {}), ...(Object.keys(data).length ? { data } : {}) }
    }

    const parent = record('p')
    const child = record('c')
    const parentCode = cell(r, 'p.code')
    const childCode = cell(r, 'c.code')
    const childInfo = cell(r, 'c.name') !== '' || columns.some((c) => c.side === 'c' && c.field && cell(r, c.key) !== '')

    if (!parent) problems.push(`No ${columns[0].header.toLowerCase()}.`)
    if (!child && childInfo) problems.push(`The ${columns.find((c) => c.key === 'c.code')!.header.toLowerCase()} is empty.`)

    let qty: number | null = null
    const qtyText = cell(r, 'qty')
    if (qtyText !== '') {
      if (/^\d+$/.test(qtyText)) qty = Number(qtyText)
      else problems.push(`Quantity "${qtyText}" must be a whole number.`)
    }
    if (parent && child && lastLineOfPair.get(`${parentCode.toLowerCase()}|${childCode.toLowerCase()}`) !== line) {
      problems.push(`The same pair is repeated on line ${lastLineOfPair.get(`${parentCode.toLowerCase()}|${childCode.toLowerCase()}`)}; that line counts.`)
    }

    const P = rel.parent_type_id
    const C = rel.child_type_id
    const pItem = parent ? existing.get(key(P, parentCode)) : undefined
    const cItem = child ? existing.get(key(C, childCode)) : undefined
    const newParent = !!parent && !pItem && !seenParents.has(parentCode.toLowerCase())
    const newChild = !!child && !cItem && !seenChildren.has(childCode.toLowerCase())
    const link = pItem && cItem ? linkOf.get(`${pItem.id}|${cItem.id}`) : undefined
    const ok = problems.length === 0
    if (ok && parent) seenParents.add(parentCode.toLowerCase())
    if (ok && child) seenChildren.add(childCode.toLowerCase())

    return {
      line,
      parentCode,
      childCode,
      qty,
      row: ok && parent ? { parent, child, qty } : null,
      problems,
      warnings,
      newParent: ok && newParent,
      newChild: ok && newChild,
      newLink: ok && !!child && !link,
      qtyChange: ok && link && qty !== null && link.qty !== qty ? { from: link.qty, to: qty } : null,
    }
  })

  return { columns, mapping, usedHeader, unknownHeaders: unknown, rows }
}

/** Rows for a template or an export, in the same column order the importer expects. */
export function exportRows(
  rel: RelationType,
  types: EntityType[],
  fields: FieldDef[],
  items: Item[],
  links: Link[],
): string[][] {
  const columns = columnsFor(rel, types, fields)
  const byId = new Map(items.map((i) => [i.id, i]))
  const text = (v: unknown) => (v === true ? 'Yes' : v === false ? 'No' : v === undefined || v === null ? '' : String(v))
  const line = (p: Item, c: Item | null, qty: number | null) =>
    columns.map((col) => {
      const it = col.key.startsWith('p.') ? p : c
      if (!it) return ''
      if (col.key.endsWith('.code')) return it.code ?? ''
      if (col.key.endsWith('.name')) return it.name ?? ''
      if (col.field) return text(it.data[col.field.key])
      if (col.key === 'qty') return qty === null ? '' : String(qty)
      return ''
    })
  const relLinks = links.filter((l) => l.relation_type_id === rel.id)
  const parents = items
    .filter((i) => i.type_id === rel.parent_type_id)
    .sort((a, b) => (a.code ?? '').localeCompare(b.code ?? '', undefined, { numeric: true }))
  const out: string[][] = [columns.map((c) => c.header)]
  for (const p of parents) {
    const mine = relLinks
      .filter((l) => l.parent_id === p.id)
      .map((l) => ({ l, c: byId.get(l.child_id) }))
      .filter((x): x is { l: Link; c: Item } => !!x.c)
      .sort((a, b) => (a.c.code ?? '').localeCompare(b.c.code ?? '', undefined, { numeric: true }))
    if (!mine.length) out.push(line(p, null, null))
    for (const { l, c } of mine) out.push(line(p, c, l.qty))
  }
  return out
}

export function templateRows(rel: RelationType, types: EntityType[], fields: FieldDef[]): string[][] {
  const columns = columnsFor(rel, types, fields)
  const example = (side: 'p' | 'c', n: number) =>
    columns.map((col) => {
      if (col.key === `${side}.code`) return side === 'p' ? 'ABC-100' : ['CL-1001', 'ST-2002'][n]
      if (col.key === `${side}.name`) return side === 'p' ? 'Rear spoiler' : ['W-clip 18 mm', 'Stud M6 x 20'][n]
      if (col.field && col.side === side && col.field.kind === 'choice') return col.field.options[side === 'p' ? 0 : [2, 0][n]] ?? ''
      return ''
    })
  const rows = [0, 1].map((n) => {
    const p = example('p', n)
    const c = example('c', n)
    return columns.map((col, i) => (col.key === 'qty' ? ['6', '4'][n] : col.key.startsWith('p.') ? p[i] : c[i]))
  })
  return [columns.map((c) => c.header), ...rows]
}
