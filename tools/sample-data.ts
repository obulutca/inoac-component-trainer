/** Made-up structure and records for testing the Excel file outside the app. */
import type { EntityType, FieldDef, Item, Link, RelationType } from '../src/lib/types'

const t = (id: string, key: string, label: string, plural: string, code: string, sort: number): EntityType => ({
  id,
  key,
  label,
  label_plural: plural,
  code_label: code,
  sort,
})
export const types = [t('T1', 'customers', 'Customer', 'Customers', 'Customer code', 1), t('T2', 'program', 'Program', 'Programs', 'Program code', 2), t('T3', 'component', 'Component', 'Components', 'Part number', 3)]
export const fields: FieldDef[] = [
  { id: 'F1', entity_type_id: 'T2', key: 'kind', label: 'Type', kind: 'choice', options: ['Spoiler', 'Wing', 'Other'], required: false, quizzable: true, sort: 1 },
  { id: 'F2', entity_type_id: 'T3', key: 'kind', label: 'Type', kind: 'choice', options: ['Stud', 'Nut', 'Clip', 'Retainer'], required: false, quizzable: true, sort: 1 },
]
export const relations: RelationType[] = [
  { id: 'R1', parent_type_id: 'T2', child_type_id: 'T3', has_qty: true },
  { id: 'R2', parent_type_id: 'T1', child_type_id: 'T2', has_qty: false },
]
const now = '2026-12-10T00:00:00Z'
const it = (id: string, type_id: string, name: string, code: string | null, data: Record<string, unknown> = {}): Item => ({
  id,
  type_id,
  name,
  code,
  data,
  status: 'verified',
  is_sample: false,
  created_at: now,
  updated_at: now,
  photos: [],
})
export const items = [
  it('C1', 'T1', 'Acme Motors', 'ACM'),
  it('P1', 'T2', '100A', null, { kind: 'Spoiler' }),
  it('P2', 'T2', '200B', 'X-200', { kind: 'Wing' }),
  it('K1', 'T3', 'Clip 18 mm gray', '00123', { kind: 'Clip' }),
  it('K2', 'T3', 'Stud M6 x 20', 'ST-6', { kind: 'Stud' }),
]
export const links: Link[] = [
  { id: 'L1', relation_type_id: 'R1', parent_id: 'P1', child_id: 'K1', qty: 6, note: null },
  { id: 'L2', relation_type_id: 'R1', parent_id: 'P1', child_id: 'K2', qty: 4, note: null },
  { id: 'L3', relation_type_id: 'R2', parent_id: 'C1', child_id: 'P1', qty: null, note: null },
]

