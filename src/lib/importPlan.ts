/**
 * Turns an uploaded workbook (or rows pasted from Excel) into an import plan: what is new, what changes,
 * what stays, and which rows have problems. Nothing is written until the plan is sent with importPayload().
 *
 * Matching an existing record: by code / part number when the row has one, otherwise by name.
 * An empty cell never clears anything. Rows are never deleted by an import.
 */
import { displayName } from './names'
import type { Rows, SheetRows } from './sheet'
import { makeKey } from './keys'
import type { EntityType, FieldDef, Item, Link, RelationType } from './types'
import { CHECK_HEADER, LISTS_SHEET, norm, START_SHEET, typeLayout, workbookModel, type LinkSheet, type StructureLike, type TypeSheet } from './workbook'

// ---------------------------------------------------------------------------
// What the file says
// ---------------------------------------------------------------------------

interface SrcRecord {
  type: EntityType
  sheet: string
  line: number
  name: string
  code: string
  /** The name cell was empty and the code stands in (pasted rows with only a part number). */
  nameFromCode?: boolean
  values: Array<{ field: FieldDef; raw: string }>
  extra: Array<{ label: string; raw: string }>
  parents: Array<{ rel: RelationType; parent: EntityType; names: string[]; raw: string }>
  /** Pasted / CSV rows repeat the same program on many lines: merge them instead of calling it a duplicate. */
  repeatable?: boolean
}

interface SrcLink {
  rel: RelationType
  sheet: string
  line: number
  parent: string
  child: string
  qty: string
}

export interface Sources {
  records: SrcRecord[]
  links: SrcLink[]
  /** Sheet-level messages: a sheet that was not read, headings not found… */
  notices: string[]
  /** Sheets that were read, with how many filled rows. */
  read: Array<{ sheet: string; rows: number }>
}

function emptySources(): Sources {
  return { records: [], links: [], notices: [], read: [] }
}

function headerRow(rows: Rows, wanted: string[]): number {
  const w = wanted.map(norm)
  for (let i = 0; i < Math.min(rows.length, 6); i++) {
    if ((rows[i] ?? []).some((c) => w.includes(norm(c)))) return i
  }
  return -1
}

const splitNames = (v: string) => {
  const seen = new Set<string>()
  return v
    .split(';')
    .map((x) => x.trim())
    .filter((x) => x && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()))
}

/** Reads the data-entry workbook made by buildWorkbook (sheets found by name, columns by heading). */
export function readWorkbookSources(book: SheetRows[], s: StructureLike, isAdmin: boolean): Sources {
  const model = workbookModel(s)
  const out = emptySources()
  for (const sheet of book) {
    const key = norm(sheet.name)
    if (key === norm(START_SHEET) || key === norm(LISTS_SHEET)) continue
    const m = model.find((x) => norm(x.name) === key)
    if (!m) {
      if (sheet.rows.some((r) => r.some(Boolean))) out.notices.push(`Sheet "${sheet.name}" was not read: the app does not know a sheet with that name.`)
      continue
    }
    if (m.kind === 'type') readTypeSheet(sheet, m, model, out, isAdmin)
    else readLinkSheet(sheet, m, out)
  }
  return out
}

function readTypeSheet(sheet: SheetRows, m: TypeSheet, model: ReturnType<typeof workbookModel>, out: Sources, isAdmin: boolean) {
  const T = m.type
  const h = headerRow(sheet.rows, ['Name', `${T.label} name`])
  if (h < 0) {
    out.notices.push(`Sheet "${sheet.name}": the Name heading was not found, so the sheet was not read. Download a fresh file from the app.`)
    return
  }
  const L = typeLayout(m, model)
  const ignore = new Set([norm(CHECK_HEADER), ...L.counts.map((c) => norm(c.header))])
  let nameCol = -1
  let codeCol = -1
  const parentCols: Array<{ col: number; p: TypeSheet['parents'][number] }> = []
  const fieldCols: Array<{ col: number; field: FieldDef }> = []
  const extraCols: Array<{ col: number; label: string }> = []
  const ignored: string[] = []
  ;(sheet.rows[h] ?? []).forEach((raw, col) => {
    const n = norm(raw)
    if (!n || ignore.has(n)) return
    if (nameCol < 0 && (n === 'name' || n === norm(`${T.label} name`))) nameCol = col
    else if (codeCol < 0 && (n === norm(T.code_label) || n === 'code')) codeCol = col
    else {
      const p = m.parents.find((x) => norm(x.parent.label) === n && !parentCols.some((y) => y.p === x))
      const f = m.fields.find((x) => norm(x.label) === n && !fieldCols.some((y) => y.field === x))
      if (p) parentCols.push({ col, p })
      else if (f) fieldCols.push({ col, field: f })
      else if (isAdmin) extraCols.push({ col, label: raw.trim() })
      else ignored.push(raw.trim())
    }
  })
  if (ignored.length)
    out.notices.push(
      `Sheet "${sheet.name}": the column${ignored.length > 1 ? 's' : ''} ${ignored.map((x) => `"${x}"`).join(', ')} ${ignored.length > 1 ? 'are' : 'is'} new. Only an admin can add new columns, so ${ignored.length > 1 ? 'they were' : 'it was'} left out.`,
    )
  let count = 0
  for (let i = h + 1; i < sheet.rows.length; i++) {
    const r = sheet.rows[i] ?? []
    const cell = (c: number) => (c < 0 ? '' : (r[c] ?? '').trim())
    const name = cell(nameCol)
    const code = cell(codeCol)
    const values = fieldCols.map((x) => ({ field: x.field, raw: cell(x.col) })).filter((x) => x.raw !== '')
    const extra = extraCols.map((x) => ({ label: x.label, raw: cell(x.col) })).filter((x) => x.raw !== '')
    const parents = parentCols.map((x) => ({ rel: x.p.rel, parent: x.p.parent, names: splitNames(cell(x.col)), raw: cell(x.col) })).filter((x) => x.names.length)
    if (!name && !code && !values.length && !extra.length && !parents.length) continue
    count++
    out.records.push({ type: T, sheet: sheet.name, line: i + 1, name, code, values, extra, parents })
  }
  out.read.push({ sheet: sheet.name, rows: count })
}

function readLinkSheet(sheet: SheetRows, m: LinkSheet, out: Sources) {
  const P = m.parent
  const C = m.child
  const h = headerRow(sheet.rows, [P.label, `${P.label} name`])
  if (h < 0) {
    out.notices.push(`Sheet "${sheet.name}": the ${P.label} heading was not found, so the sheet was not read. Download a fresh file from the app.`)
    return
  }
  const head = (sheet.rows[h] ?? []).map(norm)
  const find = (names: string[]) => head.findIndex((x) => names.map(norm).includes(x))
  const pc = find([P.label, `${P.label} name`])
  const cc = find([C.label, `${C.label} name`])
  const qc = find(['Quantity', 'Qty', 'pcs', 'pieces', 'adet'])
  let count = 0
  for (let i = h + 1; i < sheet.rows.length; i++) {
    const r = sheet.rows[i] ?? []
    const cell = (c: number) => (c < 0 ? '' : (r[c] ?? '').trim())
    const parent = cell(pc)
    const child = cell(cc)
    const qty = cell(qc)
    if (!parent && !child && !qty) continue
    count++
    out.links.push({ rel: m.rel, sheet: sheet.name, line: i + 1, parent, child, qty })
  }
  out.read.push({ sheet: sheet.name, rows: count })
}

/**
 * Rows pasted from Excel or a CSV with one row per program + part (+ quantity), e.g. a parts list.
 * Programs and parts that are not in the app yet are added.
 */
export function readFlatSources(rows: Rows, s: StructureLike, label = 'Pasted rows'): Sources {
  const out = emptySources()
  const rel = s.relations.find((r) => r.has_qty) ?? s.relations[0]
  const P = rel && s.types.find((t) => t.id === rel.parent_type_id)
  const C = rel && s.types.find((t) => t.id === rel.child_type_id)
  if (!rel || !P || !C) {
    out.notices.push('There is no link between two kinds of records to import into.')
    return out
  }
  const aliases = {
    pName: [P.label, `${P.label} name`],
    pCode: [P.code_label, `${P.label} code`, `${P.label} no`, `${P.label} number`],
    cName: [C.label, `${C.label} name`, `${C.label} description`, 'part name', 'description', 'name'],
    cCode: [C.code_label, `${C.label} code`, `${C.label} no`, `${C.label} number`, 'part number', 'part no', 'pn'],
    qty: ['quantity', 'qty', 'pcs', 'pieces', 'adet', 'count'],
  }
  const first = (rows[0] ?? []).map(norm)
  const pos: Partial<Record<keyof typeof aliases, number>> = {}
  for (const k of Object.keys(aliases) as Array<keyof typeof aliases>) {
    const i = first.findIndex((h, idx) => aliases[k].map(norm).includes(h) && !Object.values(pos).includes(idx))
    if (i >= 0) pos[k] = i
  }
  const header = Object.keys(pos).length > 0
  if (header && pos.pName === undefined && pos.pCode === undefined) {
    out.notices.push(`No ${P.label} column was found. The first row needs a heading called "${P.label}".`)
    return out
  }
  if (!header) {
    // No headings: program, part, quantity.
    pos.pName = 0
    pos.cName = 1
    if (rel.has_qty) pos.qty = 2
  }
  const body = header ? rows.slice(1) : rows
  body.forEach((r, i) => {
    const line = i + (header ? 2 : 1)
    const cell = (k: keyof typeof aliases) => (pos[k] === undefined ? '' : (r[pos[k]!] ?? '').trim())
    const pName = cell('pName')
    const pCode = cell('pCode')
    const cName = cell('cName')
    const cCode = cell('cCode')
    const qty = cell('qty')
    if (!pName && !pCode && !cName && !cCode && !qty) return
    const parentName = pName || pCode
    const childName = cName || cCode
    out.records.push({ type: P, sheet: label, line, name: parentName, code: pCode, nameFromCode: !pName && !!pCode, values: [], extra: [], parents: [], repeatable: true })
    if (childName) {
      out.records.push({ type: C, sheet: label, line, name: childName, code: cCode, nameFromCode: !cName && !!cCode, values: [], extra: [], parents: [], repeatable: true })
      out.links.push({ rel, sheet: label, line, parent: parentName, child: childName, qty })
    }
  })
  out.read.push({ sheet: label, rows: body.length })
  return out
}

// ---------------------------------------------------------------------------
// The plan
// ---------------------------------------------------------------------------

export interface PlanRecord {
  type: EntityType
  sheet: string
  line: number
  name: string
  code: string
  data: Record<string, unknown>
  match: Item | null
  action: 'new' | 'change' | 'same'
  changes: string[]
  problems: string[]
  warnings: string[]
}

type End = { rec: PlanRecord } | { item: Item }

export interface PlanLink {
  rel: RelationType
  sheet: string
  line: number
  parentText: string
  childText: string
  parent: End | null
  child: End | null
  qty: number | null
  /** From a parent column (e.g. Customer on Programs): the full list of parents this record keeps. */
  only?: End[]
  /** From a parent column: these rows are shown with their record, not as separate lines. */
  fromColumn?: boolean
  action: 'new' | 'change' | 'same'
  changes: string[]
  problems: string[]
  warnings: string[]
}

export interface NewField {
  type: EntityType
  label: string
  key: string
  kind: 'text' | 'number' | 'yesno'
  rows: number
}

export interface NewOption {
  field: FieldDef
  type: EntityType
  option: string
  rows: number
}

export interface Plan {
  records: PlanRecord[]
  links: PlanLink[]
  newFields: NewField[]
  newOptions: NewOption[]
  notices: string[]
  read: Sources['read']
}

const YES = ['yes', 'y', 'true', '1', 'evet', 'x']
const NO = ['no', 'n', 'false', '0', 'hayır', 'hayir']

function show(v: unknown): string {
  return v === true ? 'Yes' : v === false ? 'No' : v === undefined || v === null || v === '' ? 'empty' : String(v)
}

export function planImport(src: Sources, s: StructureLike, items: Item[], links: Link[], isAdmin: boolean): Plan {
  const plan: Plan = { records: [], links: [], newFields: [], newOptions: [], notices: [...src.notices], read: src.read }
  const lower = (v: string) => v.trim().toLowerCase()

  // Existing records by kind.
  const byCode = new Map<string, Map<string, Item>>()
  const byName = new Map<string, Map<string, Item>>()
  for (const it of items) {
    if (!byName.has(it.type_id)) {
      byName.set(it.type_id, new Map())
      byCode.set(it.type_id, new Map())
    }
    byName.get(it.type_id)!.set(lower(displayName(it)), it)
    if (it.code) byCode.get(it.type_id)!.set(lower(it.code), it)
  }
  const itemById = new Map(items.map((i) => [i.id, i]))

  // New columns (admins only; others were left out when reading).
  const newFieldOf = new Map<string, NewField>() // typeId|label
  for (const r of src.records) {
    for (const e of r.extra) {
      const k = `${r.type.id}|${lower(e.label)}`
      let nf = newFieldOf.get(k)
      if (!nf) {
        const taken = [...s.fields.filter((f) => f.entity_type_id === r.type.id).map((f) => f.key), ...plan.newFields.filter((f) => f.type.id === r.type.id).map((f) => f.key)]
        nf = { type: r.type, label: e.label, key: makeKey(e.label, taken), kind: 'text', rows: 0 }
        newFieldOf.set(k, nf)
        plan.newFields.push(nf)
      }
      nf.rows++
    }
  }
  for (const nf of plan.newFields) {
    const vals = src.records.flatMap((r) => (r.type.id === nf.type.id ? r.extra.filter((e) => lower(e.label) === lower(nf.label)).map((e) => lower(e.raw)) : []))
    if (vals.length && vals.every((v) => /^-?\d+([.,]\d+)?$/.test(v))) nf.kind = 'number'
    else if (vals.length && vals.every((v) => YES.includes(v) || NO.includes(v))) nf.kind = 'yesno'
  }
  const newOptionOf = new Map<string, NewOption>()

  function parse(rec: SrcRecord, warn: (m: string) => void): Record<string, unknown> {
    const data: Record<string, unknown> = {}
    for (const { field: f, raw } of rec.values) {
      if (f.kind === 'choice') {
        const hit = f.options.find((o) => lower(o) === lower(raw))
        if (hit) data[f.key] = hit
        else if (isAdmin) {
          const k = `${f.id}|${lower(raw)}`
          const no = newOptionOf.get(k) ?? { field: f, type: rec.type, option: raw, rows: 0 }
          no.rows++
          if (!newOptionOf.has(k)) {
            newOptionOf.set(k, no)
            plan.newOptions.push(no)
          }
          data[f.key] = no.option
        } else warn(`${f.label} "${raw}" is not in the list. Only an admin can add a new choice, so it was left empty.`)
      } else if (f.kind === 'yesno') {
        const v = lower(raw)
        if (YES.includes(v)) data[f.key] = true
        else if (NO.includes(v)) data[f.key] = false
        else warn(`${f.label} "${raw}" should be Yes or No. Left empty.`)
      } else if (f.kind === 'number') {
        const n = Number(raw.replace(',', '.'))
        if (Number.isFinite(n)) data[f.key] = n
        else warn(`${f.label} "${raw}" is not a number. Left empty.`)
      } else data[f.key] = raw
    }
    for (const e of rec.extra) {
      const nf = newFieldOf.get(`${rec.type.id}|${lower(e.label)}`)
      if (!nf) continue
      if (nf.kind === 'number') data[nf.key] = Number(e.raw.replace(',', '.'))
      else if (nf.kind === 'yesno') data[nf.key] = YES.includes(lower(e.raw))
      else data[nf.key] = e.raw
    }
    return data
  }

  // ---- Records ----
  const fileByName = new Map<string, PlanRecord>() // typeId|name
  const fileByCode = new Map<string, PlanRecord>()
  const claimed = new Map<string, PlanRecord>() // existing item id -> row that changes it
  const columnLinks: Array<{ rec: PlanRecord; src: SrcRecord }> = []

  for (const r of src.records) {
    const T = r.type
    const nameKey = `${T.id}|${lower(r.name)}`
    const codeKey = `${T.id}|${lower(r.code)}`
    if (r.repeatable && r.name && fileByName.has(nameKey)) {
      const first = fileByName.get(nameKey)!
      if (r.code && first.code && lower(first.code) !== lower(r.code))
        first.problems.push(`Line ${r.line} gives "${r.name}" a different ${T.code_label.toLowerCase()} (${r.code}).`)
      continue
    }
    const problems: string[] = []
    const warnings: string[] = []
    if (!r.name) problems.push('Name is missing.')
    if (r.name && fileByName.has(nameKey)) problems.push(`Same name as row ${fileByName.get(nameKey)!.line} on the ${fileByName.get(nameKey)!.sheet} sheet.`)
    if (r.code && fileByCode.has(codeKey)) problems.push(`Same ${T.code_label.toLowerCase()} as row ${fileByCode.get(codeKey)!.line}.`)

    let match = (r.code && byCode.get(T.id)?.get(lower(r.code))) || undefined
    let by: 'code' | 'name' = 'code'
    if (!match && r.name) {
      match = byName.get(T.id)?.get(lower(r.name))
      by = 'name'
    }
    // Pasted lists often put the part number in the part column.
    let byCodeInName = false
    if (!match && r.repeatable && r.name) {
      match = byCode.get(T.id)?.get(lower(r.name))
      byCodeInName = !!match
    }
    if (r.repeatable && match && claimed.has(match.id)) {
      // The same part again, written another way (name on one row, part number on another).
      if (r.name) fileByName.set(nameKey, claimed.get(match.id)!)
      continue
    }
    const name = match && (r.nameFromCode || byCodeInName) ? displayName(match) : r.name
    const changes: string[] = []
    if (match) {
      if (claimed.has(match.id) && !problems.length)
        problems.push(`Row ${claimed.get(match.id)!.line} already changes this ${T.label.toLowerCase()} (${displayName(match)}).`)
      if (name && name !== displayName(match)) {
        const other = byName.get(T.id)?.get(lower(name))
        if (other && other.id !== match.id) problems.push(`Another ${T.label.toLowerCase()} in the app is already called "${name}".`)
        else changes.push(`Name: ${displayName(match)} → ${name}`)
      }
      if (by === 'name' && r.code && lower(r.code) !== lower(match.code ?? '')) changes.push(`${T.code_label}: ${match.code ?? 'empty'} → ${r.code}`)
    } else if (r.nameFromCode && r.name) {
      warnings.push(`No name given; "${r.name}" is used as the name. You can rename it in the app.`)
    }
    const data = parse(r, (m) => warnings.push(m))
    if (match) {
      for (const [k, v] of Object.entries(data)) {
        if (JSON.stringify(match.data[k]) !== JSON.stringify(v)) {
          const label = s.fields.find((f) => f.entity_type_id === T.id && f.key === k)?.label ?? plan.newFields.find((f) => f.type.id === T.id && f.key === k)?.label ?? k
          changes.push(`${label}: ${show(match.data[k])} → ${show(v)}`)
        }
      }
    }
    const rec: PlanRecord = {
      type: T,
      sheet: r.sheet,
      line: r.line,
      name,
      code: r.code,
      data,
      match: match ?? null,
      action: match ? (changes.length ? 'change' : 'same') : 'new',
      changes,
      problems,
      warnings,
    }
    plan.records.push(rec)
    if (r.name && !fileByName.has(nameKey)) fileByName.set(nameKey, rec)
    if (r.code && !fileByCode.has(codeKey)) fileByCode.set(codeKey, rec)
    if (match && !claimed.has(match.id)) claimed.set(match.id, rec)
    if (r.parents.length) columnLinks.push({ rec, src: r })
  }

  // ---- Link ends ----
  function resolve(typeId: string, text: string, typeLabel: string, where: string): { end: End | null; problem?: string } {
    const key = lower(text)
    const rec = fileByName.get(`${typeId}|${key}`)
    if (rec) {
      if (rec.problems.length) return { end: null, problem: `${typeLabel} "${text}" has a problem on the ${rec.sheet} sheet (row ${rec.line}).` }
      return { end: { rec } }
    }
    const it = byName.get(typeId)?.get(key) ?? byCode.get(typeId)?.get(key)
    if (it) {
      const changing = claimed.get(it.id)
      if (changing && changing.problems.length) return { end: null, problem: `${typeLabel} "${text}" has a problem on the ${changing.sheet} sheet (row ${changing.line}).` }
      return { end: changing ? { rec: changing } : { item: it } }
    }
    return { end: null, problem: `${typeLabel} "${text}" is not ${where} or in the app.` }
  }
  const idOf = (e: End | null) => (!e ? null : 'item' in e ? e.item.id : e.rec.match?.id ?? null)
  const model = workbookModel(s)
  const typeSheetName = (typeId: string) => model.find((m) => m.kind === 'type' && m.type.id === typeId)?.name ?? 'its'

  // Parent columns (e.g. Customer on Programs): the full list of parents.
  for (const { rec, src: r } of columnLinks) {
    for (const p of r.parents) {
      const ends: End[] = []
      const problems: string[] = []
      const whole = p.names.length > 1 ? resolve(p.parent.id, p.raw, p.parent.label, '') : null
      const names = whole?.end ? [p.raw] : p.names
      for (const n of names) {
        const x = resolve(p.parent.id, n, p.parent.label, `on the ${typeSheetName(p.parent.id)} sheet`)
        if (x.end) ends.push(x.end)
        else problems.push(x.problem!)
      }
      const now = rec.match
        ? links
            .filter((l) => l.relation_type_id === p.rel.id && l.child_id === rec.match!.id)
            .map((l) => itemById.get(l.parent_id))
            .filter((x): x is Item => !!x)
        : []
      const want = [...new Set(ends.map((e) => idOf(e)))]
      const same = rec.match && want.every((id) => id && now.some((n) => n.id === id)) && now.length === want.length
      const changes =
        rec.match && !same && !problems.length
          ? [`${p.parent.label}: ${now.map(displayName).join('; ') || 'empty'} → ${names.join('; ')}`]
          : []
      rec.problems.push(...problems)
      if (changes.length) {
        rec.changes.push(...changes)
        if (rec.action === 'same') rec.action = 'change'
      }
      for (const end of ends) {
        plan.links.push({
          rel: p.rel,
          sheet: rec.sheet,
          line: rec.line,
          parentText: 'rec' in end ? end.rec.name : displayName(end.item),
          childText: rec.name,
          parent: end,
          child: { rec },
          qty: null,
          only: ends,
          fromColumn: true,
          action: !rec.match ? 'new' : same ? 'same' : 'change',
          changes,
          problems: [],
          warnings: [],
        })
      }
    }
  }

  // Link rows (e.g. Components per program, or pasted rows).
  const pairs = new Map<string, PlanLink[]>()
  for (const l of src.links) {
    const P = s.types.find((t) => t.id === l.rel.parent_type_id)!
    const C = s.types.find((t) => t.id === l.rel.child_type_id)!
    const problems: string[] = []
    const warnings: string[] = []
    if (!l.parent) problems.push(`No ${P.label.toLowerCase()}.`)
    if (!l.child) problems.push(`No ${C.label.toLowerCase()}.`)
    const pe = l.parent ? resolve(P.id, l.parent, P.label, `on the ${typeSheetName(P.id)} sheet`) : { end: null }
    const ce = l.child ? resolve(C.id, l.child, C.label, `on the ${typeSheetName(C.id)} sheet`) : { end: null }
    if (pe.problem) problems.push(pe.problem)
    if (ce.problem) problems.push(ce.problem)
    let qty: number | null = null
    if (l.qty !== '') {
      if (/^\d{1,6}$/.test(l.qty) && Number(l.qty) >= 1) qty = Number(l.qty)
      else problems.push(`Quantity "${l.qty}" must be a whole number from 1 to 999999.`)
    } else if (l.rel.has_qty && l.parent && l.child) warnings.push('Quantity is missing.')
    const endKey = (e: End | null, text: string) => (!e ? `t:${lower(text)}` : 'item' in e ? e.item.id : e.rec.match?.id ?? `new:${lower(e.rec.name)}`)
    const pairKey = `${l.rel.id}|${endKey(pe.end, l.parent)}|${endKey(ce.end, l.child)}`
    const group = pairs.get(pairKey) ?? []
    const pid = idOf(pe.end)
    const cid = idOf(ce.end)
    const existing = pid && cid ? links.find((x) => x.relation_type_id === l.rel.id && x.parent_id === pid && x.child_id === cid) : undefined
    const changes: string[] = []
    let action: PlanLink['action'] = 'new'
    if (existing) {
      if (qty !== null && existing.qty !== qty) {
        action = 'change'
        changes.push(`Quantity: ${existing.qty ?? 'empty'} → ${qty}`)
      } else action = 'same'
    }
    const link: PlanLink = {
      rel: l.rel,
      sheet: l.sheet,
      line: l.line,
      parentText: l.parent,
      childText: l.child,
      parent: pe.end,
      child: ce.end,
      qty,
      action,
      changes,
      problems,
      warnings,
    }
    group.push(link)
    pairs.set(pairKey, group)
  }

  // Group first so 5, 5, 7 holds all three rows, in any order.
  for (const group of pairs.values()) {
    const first = group[0]
    if (group.some((l) => l.qty !== first.qty)) {
      for (const link of group) link.problems.push('This pair has different quantities. Keep one row.')
    } else if (group.every((l) => !l.problems.length)) {
      plan.links.push(first)
      continue
    }
    plan.links.push(...group)
  }

  return plan
}

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

export interface ImportResult {
  new_fields: number
  new_options: number
  new_records: number
  updated_records: number
  new_links: number
  updated_links: number
  removed_links: number
}

/** The plan as the import_workbook database function expects it. */
export function importPayload(plan: Plan, applyChanges: boolean, verify: boolean) {
  const sendRecord = (r: PlanRecord) => !r.problems.length && (r.action === 'new' || (r.action === 'change' && applyChanges))
  // The name a record has after the import (a skipped change keeps the old name).
  const finalName = (e: End) => ('item' in e ? displayName(e.item) : e.rec.match && !sendRecord(e.rec) ? displayName(e.rec.match) : e.rec.name)
  const endOk = (e: End | null) => !!e && ('item' in e || !e.rec.problems.length)
  const usedFields = new Set(plan.records.filter(sendRecord).flatMap((r) => Object.keys(r.data).map((k) => `${r.type.id}|${k}`)))
  const usedOptions = new Set(plan.records.filter(sendRecord).flatMap((r) => Object.entries(r.data).map(([k, v]) => `${r.type.id}|${k}|${String(v).toLowerCase()}`)))
  return {
    verify,
    fields: plan.newFields
      .filter((f) => usedFields.has(`${f.type.id}|${f.key}`))
      .map((f) => ({ type_id: f.type.id, key: f.key, label: f.label, kind: f.kind })),
    options: plan.newOptions
      .filter((o) => usedOptions.has(`${o.type.id}|${o.field.key}|${o.option.toLowerCase()}`))
      .map((o) => ({ field_id: o.field.id, option: o.option })),
    records: plan.records.filter(sendRecord).map((r) => ({
      type_id: r.type.id,
      match_id: r.match?.id ?? null,
      name: r.name,
      code: r.code || null,
      data: r.data,
    })),
    links: plan.links
      .filter((l) => !l.problems.length && endOk(l.parent) && endOk(l.child))
      .filter((l) => l.action === 'new' || (l.action === 'change' && applyChanges))
      .filter((l) => !l.fromColumn || !('rec' in l.child!) || l.child.rec.action === 'new' || applyChanges)
      .map((l) => ({
        relation_id: l.rel.id,
        parent: finalName(l.parent!),
        child: finalName(l.child!),
        qty: l.qty,
        ...(l.only ? { only: l.only.map(finalName) } : {}),
      })),
  }
}

/** Short numbers for the preview. */
export function planSummary(plan: Plan, applyChanges: boolean) {
  const recs = plan.records
  const visibleLinks = plan.links.filter((l) => !l.fromColumn)
  const rowsWithProblems = recs.filter((r) => r.problems.length).length + visibleLinks.filter((l) => l.problems.length).length
  return {
    newRecords: recs.filter((r) => !r.problems.length && r.action === 'new'),
    changed: recs.filter((r) => !r.problems.length && r.action === 'change'),
    same: recs.filter((r) => !r.problems.length && r.action === 'same').length,
    newLinks: visibleLinks.filter((l) => !l.problems.length && l.action === 'new').length,
    changedLinks: visibleLinks.filter((l) => !l.problems.length && l.action === 'change').length,
    rowsWithProblems,
    warnings: recs.filter((r) => r.warnings.length).length + visibleLinks.filter((l) => l.warnings.length).length,
    applyChanges,
  }
}
