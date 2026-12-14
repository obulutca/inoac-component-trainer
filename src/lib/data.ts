import { supabase } from './supabase'
import { removeStoredFiles } from './photos'
import { byName } from './names'
import type { ImportResult } from './importPlan'
import type { Item, Link, LinkWithItem, Photo, Profile, Role, Similar, SimilarWithItem, Status } from './types'

const PHOTO_COLS = 'id,item_id,path,thumb_path,sort'
const ITEM_COLS = `id,type_id,code,name,data,status,first_verified_at,is_sample,created_at,updated_at,item_photos(${PHOTO_COLS})`
const LINK_COLS = 'id,relation_type_id,parent_id,child_id,qty,note'
const SIMILAR_COLS = 'id,a_id,b_id,note'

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

export { byName, codeHint, displayName } from './names'

/** Turns database errors into sentences a person can act on. */
export function errorText(e: unknown): string {
  const err = e as { code?: string; message?: string } | null
  if (err?.code === '23505' && err.message?.includes('name_uniq')) return 'That name is already used by another record of this kind.'
  if (err?.code === '23505') return 'That code is already used by another record.'
  if (err?.code === '23502' || err?.message?.includes('items_name_not_blank')) return 'A name is required.'
  if (err?.code === '42501') return 'Your account is not allowed to do this.'
  if (err?.message?.includes('Failed to fetch')) return 'No connection. Check the internet and try again.'
  return err?.message || 'Something went wrong. Please try again.'
}

const PAGE = 1000 // the most rows the database returns per request

/** Reads every row, page by page, so lists keep working past 1000 records. */
async function readAll<T>(table: 'items' | 'links' | 'similar_items', cols: string, filter?: { column: string; value: string }): Promise<T[]> {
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

export async function listItems(typeId: string): Promise<Item[]> {
  const raw = await readAll<RawItem>('items', ITEM_COLS, { column: 'type_id', value: typeId })
  return raw.map(toItem).sort(byName)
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

/** Only the records with these ids (for example the parts in one saved result). */
export async function loadItems(ids: string[]): Promise<Item[]> {
  const out: Item[] = []
  const unique = [...new Set(ids)]
  for (let i = 0; i < unique.length; i += 200) {
    const { data, error } = await supabase.from('items').select(ITEM_COLS).in('id', unique.slice(i, i + 200))
    if (error) throw error
    out.push(...((data ?? []) as unknown as RawItem[]).map(toItem))
  }
  return out
}

/** A different admin may have verified this record since Check opened. */
export async function rejectItem(item: Item): Promise<void> {
  const { data, error } = await supabase.from('items').delete()
    .eq('id', item.id).eq('status', 'needs_check').is('first_verified_at', null)
    .select('id').maybeSingle()
  if (error) throw error
  if (!data) throw new Error('This record changed. Refresh Check and try again.')
  await removeStoredFiles(item.photos)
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

/** Everything practice needs: all records (with photos), all links and the look-alike pairs. */
export async function loadAllForQuiz(): Promise<{ items: Item[]; links: Link[]; similar: Similar[] }> {
  const [items, links, similar] = await Promise.all([
    readAll<RawItem>('items', ITEM_COLS),
    readAll<Link>('links', LINK_COLS),
    readAll<Similar>('similar_items', SIMILAR_COLS),
  ])
  return { items: items.map(toItem), links, similar }
}

// ---------------------------------------------------------------------------
// Checking: records waiting for an admin
// ---------------------------------------------------------------------------

export async function listWaiting(): Promise<Item[]> {
  const raw = await readAll<RawItem>('items', ITEM_COLS, { column: 'status', value: 'needs_check' })
  return raw.map(toItem).sort(byName)
}

/** Window event: something was verified or sent back, so the waiting count in the menu should refresh. */
export const WAITING_CHANGED = 'ct:waiting-changed'

export async function countWaiting(): Promise<number> {
  const { count, error } = await supabase.from('items').select('id', { count: 'exact', head: true }).eq('status', 'needs_check')
  if (error) throw error
  return count ?? 0
}

export async function verifyItems(ids: string[]): Promise<void> {
  for (let i = 0; i < ids.length; i += 200) {
    const { error } = await supabase.from('items').update({ status: 'verified' }).in('id', ids.slice(i, i + 200))
    if (error) throw error
  }
}

// ---------------------------------------------------------------------------
// Look-alikes
// ---------------------------------------------------------------------------

type RawSimilar = Similar & { a: RawItem | null; b: RawItem | null }

export async function similarOf(itemId: string): Promise<SimilarWithItem[]> {
  const { data, error } = await supabase
    .from('similar_items')
    .select(`${SIMILAR_COLS},a:items!similar_items_a_id_fkey(${ITEM_COLS}),b:items!similar_items_b_id_fkey(${ITEM_COLS})`)
    .or(`a_id.eq.${itemId},b_id.eq.${itemId}`)
  if (error) throw error
  return ((data ?? []) as unknown as RawSimilar[]).flatMap(({ a, b, ...pair }) => {
    const other = pair.a_id === itemId ? b : a
    return other ? [{ ...pair, item: toItem(other) }] : []
  })
}

export async function addSimilar(x: string, y: string, note: string | null): Promise<void> {
  const [a_id, b_id] = x < y ? [x, y] : [y, x]
  const { error } = await supabase.from('similar_items').upsert({ a_id, b_id, note }, { onConflict: 'a_id,b_id' })
  if (error) throw error
}

export async function setSimilarNote(id: string, note: string | null): Promise<void> {
  const { error } = await supabase.from('similar_items').update({ note }).eq('id', id)
  if (error) throw error
}

export async function removeSimilar(id: string): Promise<void> {
  const { error } = await supabase.from('similar_items').delete().eq('id', id)
  if (error) throw error
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

/** Sends an import plan to the database in one transaction (all or nothing). See importPayload(). */
export async function importWorkbook(payload: unknown): Promise<ImportResult> {
  const { data, error } = await supabase.rpc('import_workbook', { p: payload })
  if (error) throw error
  return data as ImportResult
}
