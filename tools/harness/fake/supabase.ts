/**
 * Stand-in for src/lib/supabase.ts (swapped in by tools/harness/vite.fake.config.ts).
 * Serves the made-up rows in ./data.ts so every screen can be opened without the real database.
 * Writes are accepted and forgotten. Signed in as the admin from data.ts.
 */
import * as db from './data'

type Row = Record<string, unknown>
type Result = { data: unknown; error: null; count?: number | null }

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
}

export const isConfigured = true

const byId = (t: string, id: unknown) => tables[t].find((r) => r.id === id)
const withPhotos = (it: Row | undefined) =>
  it ? { ...it, item_photos: db.item_photos.filter((p) => p.item_id === it.id) } : null

class Query implements PromiseLike<Result> {
  private filters: Array<(r: Row) => boolean> = []
  private sort: { col: string; asc: boolean } | null = null
  private from = 0
  private to = Infinity
  private one: 'single' | 'maybe' | null = null
  private cols = '*'
  private head = false
  private write = false

  constructor(private table: string) {}

  select(cols = '*', opts?: { head?: boolean }) {
    this.cols = cols
    this.head = !!opts?.head
    return this
  }
  insert() { this.write = true; return this }
  update() { this.write = true; return this }
  upsert() { this.write = true; return this }
  delete() { this.write = true; return this }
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
    if (this.write) return { data: this.one ? (tables[this.table]?.[0] ?? null) : null, error: null }
    let rows = (tables[this.table] ?? []).filter((r) => this.filters.every((f) => f(r)))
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
    return new Promise<Result>((resolve) => setTimeout(() => resolve(this.run()), 40)).then(ok, bad)
  }
}

const session = { user: { id: 'u-admin', email: 'admin@example.com' }, access_token: 'fake' }

export const supabase = {
  from: (t: string) => new Query(t),
  rpc: async () => ({ data: null, error: null }),
  auth: {
    getSession: async () => ({ data: { session }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signInWithPassword: async () => ({ data: { session }, error: null }),
    signUp: async () => ({ data: { session }, error: null }),
    signOut: async () => ({ error: null }),
  },
  storage: {
    from: () => ({
      createSignedUrls: async (paths: string[]) => ({ data: paths.map((path) => ({ path, signedUrl: '' })), error: null }),
      upload: async () => ({ data: null, error: null }),
      remove: async () => ({ data: null, error: null }),
    }),
  },
}
