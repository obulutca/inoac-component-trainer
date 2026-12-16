export type Role = 'pending' | 'viewer' | 'editor' | 'admin'
export type Status = 'needs_check' | 'verified'
export type FieldKind = 'text' | 'number' | 'choice' | 'yesno'

export interface Profile {
  id: string
  email: string | null
  display_name: string | null
  role: Role
  created_at: string
}

export interface EntityType {
  id: string
  key: string
  label: string
  label_plural: string
  code_label: string
  quiz_names: boolean
  sort: number
}

export interface FieldDef {
  id: string
  entity_type_id: string
  key: string
  label: string
  kind: FieldKind
  options: string[]
  required: boolean
  quizzable: boolean
  sort: number
}

export interface RelationType {
  id: string
  parent_type_id: string
  child_type_id: string
  has_qty: boolean
}

export interface Photo {
  id: string
  item_id: string
  path: string
  thumb_path: string | null
  sort: number
}

export interface Item {
  id: string
  type_id: string
  code: string | null
  name: string | null
  data: Record<string, unknown>
  status: Status
  first_verified_at: string | null
  is_sample: boolean
  created_at: string
  updated_at: string
  photos: Photo[]
}

export interface Link {
  id: string
  relation_type_id: string
  parent_id: string
  child_id: string
  qty: number | null
  note: string | null
}

/** A link together with the item on the other side of it. */
export interface LinkWithItem extends Link {
  item: Item
}

/** Two records people easily confuse, with a tip on how to tell them apart. Stored once per pair. */
export interface Similar {
  id: string
  a_id: string
  b_id: string
  note: string | null
}

/** A look-alike seen from one record: the other record and the tip. */
export interface SimilarWithItem extends Similar {
  item: Item
}
