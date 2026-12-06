/**
 * Admin changes to the structure: kinds of records, their fields and which kind holds which.
 * The database only lets admins write these tables; keys never change once made, so links and saved
 * values keep working when labels are renamed.
 */
import { supabase } from './supabase'
import type { EntityType, FieldDef, FieldKind } from './types'

const TR: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', İ: 'i', ö: 'o', ş: 's', ü: 'u' }

/** "Brake light?" -> "brake_light"; adds _2, _3 … when the key is taken. */
export function makeKey(label: string, taken: Iterable<string>, sep = '_', fallback = 'field'): string {
  const base =
    label
      .replace(/[çğıİöşü]/gi, (c) => TR[c.toLowerCase()] ?? TR[c] ?? c)
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, sep)
      .replace(new RegExp(`^\\${sep}+|\\${sep}+$`, 'g'), '')
      .slice(0, 40) || fallback
  const used = new Set(taken)
  let key = base
  for (let n = 2; used.has(key); n++) key = `${base}${sep}${n}`
  return key
}

async function must<T>(p: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  const { data, error } = await p
  if (error) throw error
  return data
}

// ---------------------------------------------------------------------------
// Counts, to say what a delete would touch
// ---------------------------------------------------------------------------

export async function countItemsOfType(typeId: string): Promise<number> {
  const { count, error } = await supabase.from('items').select('id', { count: 'exact', head: true }).eq('type_id', typeId)
  if (error) throw error
  return count ?? 0
}

export async function countLinksOf(relationId: string): Promise<number> {
  const { count, error } = await supabase.from('links').select('id', { count: 'exact', head: true }).eq('relation_type_id', relationId)
  if (error) throw error
  return count ?? 0
}

// ---------------------------------------------------------------------------
// Kinds of records
// ---------------------------------------------------------------------------

export interface TypeInput {
  label: string
  label_plural: string
  code_label: string
}

export async function addType(input: TypeInput, existing: EntityType[]): Promise<void> {
  const key = makeKey(input.label_plural, existing.map((t) => t.key), '-', 'kind')
  const sort = Math.max(0, ...existing.map((t) => t.sort)) + 1
  await must(supabase.from('entity_types').insert({ ...input, key, sort }))
}

export async function updateType(id: string, input: TypeInput): Promise<void> {
  await must(supabase.from('entity_types').update(input).eq('id', id))
}

export async function deleteType(id: string): Promise<void> {
  await must(supabase.from('entity_types').delete().eq('id', id))
}

/** Saves a new order: position in the list becomes the sort number. */
async function saveOrder(table: 'entity_types' | 'field_defs', ids: string[]): Promise<void> {
  await Promise.all(ids.map((id, i) => must(supabase.from(table).update({ sort: i + 1 }).eq('id', id))))
}

export function moveInList<T extends { id: string }>(list: T[], id: string, by: -1 | 1): string[] | null {
  const ids = list.map((x) => x.id)
  const i = ids.indexOf(id)
  const j = i + by
  if (i < 0 || j < 0 || j >= ids.length) return null
  ;[ids[i], ids[j]] = [ids[j], ids[i]]
  return ids
}

export async function moveType(types: EntityType[], id: string, by: -1 | 1): Promise<void> {
  const ids = moveInList(types, id, by)
  if (ids) await saveOrder('entity_types', ids)
}

// ---------------------------------------------------------------------------
// Fields
// ---------------------------------------------------------------------------

export interface FieldInput {
  label: string
  kind: FieldKind
  options: string[]
  required: boolean
  quizzable: boolean
}

export async function addField(typeId: string, input: FieldInput, existing: FieldDef[]): Promise<void> {
  const mine = existing.filter((f) => f.entity_type_id === typeId)
  // 'code' and 'name' are columns of every record, so a field may not use them as its key.
  const taken = [...mine.map((f) => f.key), 'code', 'name']
  const key = makeKey(input.label, taken)
  const sort = Math.max(0, ...mine.map((f) => f.sort)) + 1
  await must(supabase.from('field_defs').insert({ ...input, entity_type_id: typeId, key, sort }))
}

export async function updateField(id: string, input: FieldInput): Promise<void> {
  await must(supabase.from('field_defs').update(input).eq('id', id))
}

export async function deleteField(id: string): Promise<void> {
  await must(supabase.from('field_defs').delete().eq('id', id))
}

export async function moveField(fields: FieldDef[], id: string, by: -1 | 1): Promise<void> {
  const ids = moveInList(fields, id, by)
  if (ids) await saveOrder('field_defs', ids)
}

// ---------------------------------------------------------------------------
// Which kind holds which
// ---------------------------------------------------------------------------

export async function addRelation(parentTypeId: string, childTypeId: string, hasQty: boolean): Promise<void> {
  await must(supabase.from('relation_types').insert({ parent_type_id: parentTypeId, child_type_id: childTypeId, has_qty: hasQty }))
}

export async function setRelationQty(id: string, hasQty: boolean): Promise<void> {
  await must(supabase.from('relation_types').update({ has_qty: hasQty }).eq('id', id))
}

export async function deleteRelation(id: string): Promise<void> {
  await must(supabase.from('relation_types').delete().eq('id', id))
}
