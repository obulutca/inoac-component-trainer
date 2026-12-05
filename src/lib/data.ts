import { supabase } from './supabase'
import { removeStoredFiles } from './photos'
import type { Item, Link, LinkWithItem, Photo, Profile, Role, Status } from './types'

const PHOTO_COLS = 'id,item_id,path,thumb_path,sort'
const ITEM_COLS = `id,type_id,code,name,data,status,is_sample,created_at,updated_at,item_photos(${PHOTO_COLS})`
const LINK_COLS = 'id,relation_type_id,parent_id,child_id,qty,note'

type RawItem = Omit<Item, 'photos'> & { item_photos?: Photo[] | null }
type RawLink = Link & { item: RawItem | null }

function toItem(raw: RawItem): Item {
  const { item_photos, ...rest } = raw
  return {
    ...rest,
    data: rest.data ?? {},
    photos: [...(item_photos ?? [])].sort((a, b) => a.sort - b.sort),
  }
}

/** Turns database errors into sentences a person can act on. */
export function errorText(e: unknown): string {
  const err = e as { code?: string; message?: string } | null
  if (err?.code === '23505') return 'That code is already used by another record.'
  if (err?.code === '42501') return 'Your account is not allowed to do this.'
  if (err?.message?.includes('Failed to fetch')) return 'No connection. Check the internet and try again.'
  return err?.message || 'Something went wrong. Please try again.'
}

export function displayName(item: Pick<Item, 'code' | 'name'>): string {
  return item.name?.trim() || item.code?.trim() || 'No name'
}

const PAGE = 1000 // the most rows the database returns per request

/** Reads every row, page by page, so lists keep working past 1000 records. */
async function readAll<T>(table: 'items' | 'links', cols: string, filter?: { column: string; value: string }): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += PAGE) {
    let q = supabase.from(table).select(cols).order('id').range(from, from + PAGE - 1)
    if (filter) q = q.eq(filter.column, filter.value)
    const { data, error } = await q
    if (error) throw error
    rows.push(...((data ?? []) as unknown as T[]))
    if (!data || data.length < PAGE) return rows
  }
}

function byCode(a: Item, b: Item): number {
  return (a.code ?? '').localeCompare(b.code ?? '', undefined, { numeric: true, sensitivity: 'base' })
}

export async function listItems(typeId: string): Promise<Item[]> {
  const raw = await readAll<RawItem>('items', ITEM_COLS, { column: 'type_id', value: typeId })
  return raw.map(toItem).sort(byCode)
}

export async function getItem(id: string): Promise<Item | null> {
  const { data, error } = await supabase.from('items').select(ITEM_COLS).eq('id', id).maybeSingle()
  if (error) throw error
  return data ? toItem(data as unknown as RawItem) : null
}

export interface ItemInput {
  type_id: string
  code: string | null
  name: string | null
  data: Record<string, unknown>
  status?: Status
}

export async function createItem(input: ItemInput): Promise<Item> {
  const { data, error } = await supabase.from('items').insert(input).select(ITEM_COLS).single()
  if (error) throw error
  return toItem(data as unknown as RawItem)
}

export async function updateItem(id: string, patch: Partial<ItemInput>): Promise<void> {
  const { error } = await supabase.from('items').update(patch).eq('id', id)
  if (error) throw error
}

export async function deleteItem(item: Item): Promise<void> {
  await removeStoredFiles(item.photos)
  const { error } = await supabase.from('items').delete().eq('id', item.id)
  if (error) throw error
}

/** Items linked under a parent (for example the components of a program). */
export async function childLinks(parentId: string): Promise<LinkWithItem[]> {
  const { data, error } = await supabase
    .from('links')
    .select(`${LINK_COLS},item:items!links_child_id_fkey(${ITEM_COLS})`)
    .eq('parent_id', parentId)
  if (error) throw error
  return ((data ?? []) as unknown as RawLink[])
    .filter((l) => l.item)
    .map((l) => ({ ...l, item: toItem(l.item as RawItem) }))
}

/** Items a child is linked to (for example the programs a component is used on). */
export async function parentLinks(childId: string): Promise<LinkWithItem[]> {
  const { data, error } = await supabase
    .from('links')
    .select(`${LINK_COLS},item:items!links_parent_id_fkey(${ITEM_COLS})`)
    .eq('child_id', childId)
  if (error) throw error
  return ((data ?? []) as unknown as RawLink[])
    .filter((l) => l.item)
    .map((l) => ({ ...l, item: toItem(l.item as RawItem) }))
}

/** Number of linked children per parent, for list pages. */
export async function childCounts(relationTypeId: string): Promise<Record<string, number>> {
  const rows = await readAll<{ parent_id: string }>('links', 'parent_id', { column: 'relation_type_id', value: relationTypeId })
  const counts: Record<string, number> = {}
  for (const row of rows) {
    counts[row.parent_id] = (counts[row.parent_id] ?? 0) + 1
  }
  return counts
}

export async function setLink(relationTypeId: string, parentId: string, childId: string, qty: number | null) {
  const { error } = await supabase
    .from('links')
    .upsert(
      { relation_type_id: relationTypeId, parent_id: parentId, child_id: childId, qty },
      { onConflict: 'relation_type_id,parent_id,child_id' },
    )
  if (error) throw error
}

export async function setLinkQty(linkId: string, qty: number | null) {
  const { error } = await supabase.from('links').update({ qty }).eq('id', linkId)
  if (error) throw error
}

export async function removeLink(linkId: string) {
  const { error } = await supabase.from('links').delete().eq('id', linkId)
  if (error) throw error
}

export async function listProfiles(): Promise<Profile[]> {
  const { data, error } = await supabase.from('profiles').select('*').order('created_at')
  if (error) throw error
  return (data ?? []) as Profile[]
}

export async function setRole(userId: string, role: Role) {
  const { error } = await supabase.from('profiles').update({ role }).eq('id', userId)
  if (error) throw error
}

export async function countSamples(): Promise<number> {
  const { count, error } = await supabase.from('items').select('id', { count: 'exact', head: true }).eq('is_sample', true)
  if (error) throw error
  return count ?? 0
}

export async function deleteSampleData(): Promise<number> {
  const { data, error } = await supabase.rpc('delete_sample_data')
  if (error) throw error
  return (data as number | null) ?? 0
}

/** Everything practice needs: all records (with photos) and all links. */
export async function loadAllForQuiz(): Promise<{ items: Item[]; links: Link[] }> {
  const [items, links] = await Promise.all([readAll<RawItem>('items', ITEM_COLS), readAll<Link>('links', LINK_COLS)])
  return { items: items.map(toItem), links }
}
