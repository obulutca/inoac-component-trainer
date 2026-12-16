/**
 * Stand-in for src/lib/supabase.ts (swapped in by tools/harness/vite.fake.config.ts).
 * Serves the made-up rows in ./data.ts so every screen can be opened without the real database.
 * Writes last until reload. Signed in as the admin from data.ts.
 */
import * as db from './data'

type Row = Record<string, unknown>
type Result = { data: unknown; error: { message: string } | null; count?: number | null }

const tables: Record<string, Row[]> = {
  profiles: db.profiles,
  entity_types: db.entity_types,
  field_defs: db.field_defs,
  relation_types: db.relation_types,
  settings: db.settings,
  items: db.items,
  item_photos: db.item_photos,
  links: db.links,
  similar_items: db.similar_items,
  operators: db.operators,
  attempts: db.attempts,
  attempt_answers: db.attempt_answers,
  attempt_signatures: [],
}

export const isConfigured = true

const byId = (t: string, id: unknown) => tables[t].find((r) => r.id === id)
const withPhotos = (it: Row | undefined) =>
  it ? { ...it, item_photos: db.item_photos.filter((p) => p.item_id === it.id) } : null

const files = new Map<string, string>()
const now = () => new Date().toISOString()

function writeRow(table: string, values: Row, old?: Row): Row {
  const row = old ?? { id: crypto.randomUUID(), created_at: now() }
  const first = old?.first_verified_at
  if (table === 'attempt_signatures') {
    if (old || tables[table].some((s) => s.attempt_id === values.attempt_id && s.role === values.role)) {
      throw new Error('This signature already exists.')
    }
    row.signed_at = now()
    row.signed_by = session.user.id
  }
  Object.assign(row, values)
  if (table === 'items') {
    row.status ??= 'needs_check'
    row.is_sample ??= false
    row.updated_at = now()
    row.first_verified_at = first ?? (row.status === 'verified' ? now() : null)
  }
  if (!old) tables[table].push(row)
  return row
}

function removeRows(table: string, rows: Row[]) {
  const ids = new Set(rows.map((row) => row.id))
  if (table === 'items') {
    removeRows('links', db.links.filter((r) => ids.has(r.parent_id) || ids.has(r.child_id)))
    removeRows('similar_items', db.similar_items.filter((r) => ids.has(r.a_id) || ids.has(r.b_id)))
    removeRows('item_photos', db.item_photos.filter((r) => ids.has(r.item_id)))
    for (const answer of db.attempt_answers) {
      for (const key of ['subject_id', 'picked_id', 'correct_id', 'parent_id']) {
        if (ids.has(answer[key])) answer[key] = null
      }
    }
  }
  if (table === 'operators') removeRows('attempts', db.attempts.filter((r) => ids.has(r.operator_id)))
  if (table === 'attempts') removeRows('attempt_answers', db.attempt_answers.filter((r) => ids.has(r.attempt_id)))
  if (table === 'attempts') removeRows('attempt_signatures', tables.attempt_signatures.filter((r) => ids.has(r.attempt_id)))
  if (table === 'relation_types') removeRows('links', db.links.filter((r) => ids.has(r.relation_type_id)))
  const target = tables[table]
  for (const row of rows) target.splice(target.indexOf(row), 1)
}

function saveAttempt(p: Row): Result {
  const operator = p.operator as { name: string; badge: string }
  const answers = p.answers as Row[]
  const badge = operator.badge || null
  const known = db.operators.find((o) => badge
    ? String(o.badge ?? '').toLowerCase() === badge.toLowerCase()
    : !o.badge && String(o.name).toLowerCase() === operator.name.toLowerCase())
  const who = known ?? writeRow('operators', { name: operator.name || badge, badge })
  const total = answers.length
  const correct = answers.filter((a) => a.is_right).length
  const pass_mark = p.mode === 'exam' ? Number(db.settings.find((r) => r.key === 'exam_pass_mark')?.value ?? 80) : null
  const passed = pass_mark === null ? null : correct * 100 >= pass_mark * total
  const attempt = writeRow('attempts', {
    mode: p.mode, operator_id: who.id, run_by: session.user.id,
    runner: { display_name: byId('profiles', session.user.id)?.display_name },
    scope: p.scope, scope_label: p.scope_label, seconds: p.seconds || null,
    started_at: p.started_at, finished_at: now(), correct, total, pass_mark, passed,
  })
  for (const answer of answers) writeRow('attempt_answers', { ...answer, attempt_id: attempt.id })
  return { data: { id: attempt.id, correct, total, pass_mark, passed }, error: null }
}

class Query implements PromiseLike<Result> {
  private filters: Array<(r: Row) => boolean> = []
  private sort: { col: string; asc: boolean } | null = null
  private from = 0
  private to = Infinity
  private one: 'single' | 'maybe' | null = null
  private cols = '*'
  private head = false
  private write?: (matches: Row[]) => Row[]

  constructor(private table: string) {}

  select(cols = '*', opts?: { head?: boolean }) {
    this.cols = cols
    this.head = !!opts?.head
    return this
  }
  insert(values: Row | Row[]) {
    this.write = () => [values].flat().map((row) => writeRow(this.table, row))
    return this
  }
  update(values: Row) {
    this.write = (rows) => rows.map((row) => writeRow(this.table, values, row))
    return this
  }
  upsert(values: Row, opts?: { onConflict?: string }) {
    const keys = opts?.onConflict?.split(',') ?? [this.table === 'settings' ? 'key' : 'id']
    this.write = () => {
      const old = tables[this.table].find((r) => keys.every((k) => r[k] === values[k]))
      return [writeRow(this.table, values, old)]
    }
    return this
  }
  delete() {
    this.write = (rows) => { removeRows(this.table, rows); return rows }
    return this
  }
  is(c: string, v: unknown) { return this.eq(c, v) }
  eq(c: string, v: unknown) { this.filters.push((r) => r[c] === v); return this }
  neq(c: string, v: unknown) { this.filters.push((r) => r[c] !== v); return this }
  in(c: string, v: unknown[]) { this.filters.push((r) => v.includes(r[c])); return this }
  gte(c: string, v: string) { this.filters.push((r) => String(r[c]) >= v); return this }
  or(expr: string) {
    const parts = expr.split(',').map((p) => p.split('.eq.'))
    this.filters.push((r) => parts.some(([c, v]) => String(r[c]) === v))
    return this
  }
  order(col: string, opts?: { ascending?: boolean }) { this.sort = { col, asc: opts?.ascending !== false }; return this }
  range(a: number, b: number) { this.from = a; this.to = b + 1; return this }
  limit(n: number) { this.to = this.from + n; return this }
  single() { this.one = 'single'; return this }
  maybeSingle() { this.one = 'maybe'; return this }

  private embed(r: Row): Row {
    const out: Row = { ...r }
    if (this.table === 'items' && this.cols.includes('item_photos(')) Object.assign(out, withPhotos(r))
    if (this.table === 'links') {
      if (this.cols.includes('links_child_id_fkey')) out.item = withPhotos(byId('items', r.child_id))
      if (this.cols.includes('links_parent_id_fkey')) out.item = withPhotos(byId('items', r.parent_id))
    }
    if (this.table === 'similar_items' && this.cols.includes('similar_items_a_id_fkey')) {
      out.a = withPhotos(byId('items', r.a_id))
      out.b = withPhotos(byId('items', r.b_id))
    }
    return out
  }

  private run(): Result {
    let rows = (tables[this.table] ?? []).filter((r) => this.filters.every((f) => f(r)))
    if (this.write) rows = this.write(rows)
    if (this.sort) {
      const { col, asc } = this.sort
      rows = [...rows].sort((a, b) => (String(a[col]) < String(b[col]) ? -1 : String(a[col]) > String(b[col]) ? 1 : 0) * (asc ? 1 : -1))
    }
    const count = rows.length
    if (this.head) return { data: null, error: null, count }
    rows = rows.slice(this.from, this.to).map((r) => this.embed(r))
    if (this.one) return { data: rows[0] ?? null, error: null }
    return { data: rows, error: null, count }
  }

  then<A = Result, B = never>(ok?: ((v: Result) => A | PromiseLike<A>) | null, bad?: ((e: unknown) => B | PromiseLike<B>) | null) {
    return new Promise<void>((resolve) => setTimeout(resolve, 40)).then(() => this.run()).then(ok, bad)
  }
}

const session = { user: { id: 'u-admin', email: 'admin@example.com' }, access_token: 'fake' }

export const supabase = {
  from: (t: string) => new Query(t),
  rpc: async (name: string, args?: { p: Row }): Promise<Result> => {
    if (name === 'save_attempt' && args) return saveAttempt(args.p)
    if (name === 'import_workbook') return {
      data: { new_fields: 0, new_options: 0, new_records: 0, updated_records: 0, new_links: 0, updated_links: 0, removed_links: 0 },
      error: null,
    }
    if (name === 'delete_sample_data') {
      const samples = db.items.filter((r) => r.is_sample)
      removeRows('items', samples)
      return { data: samples.length, error: null }
    }
    return { data: null, error: { message: 'Not available in the demo.' } }
  },
  auth: {
    getSession: async () => ({ data: { session }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signInWithPassword: async () => ({ data: { session }, error: null }),
    signUp: async () => ({ data: { session }, error: null }),
    signOut: async () => ({ error: null }),
  },
  storage: {
    from: () => ({
      createSignedUrls: async (paths: string[]) => ({ data: paths.map((path) => ({ path, signedUrl: files.get(path) ?? '' })), error: null }),
      upload: async (path: string, blob: Blob) => {
        files.set(path, URL.createObjectURL(blob))
        return { data: { path }, error: null }
      },
      remove: async (paths: string[]) => {
        for (const path of paths) {
          const url = files.get(path)
          if (url) URL.revokeObjectURL(url)
          files.delete(path)
        }
        return { data: null, error: null }
      },
    }),
  },
}
