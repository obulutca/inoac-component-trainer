import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { supabase } from './supabase'
import type { EntityType, FieldDef, RelationType } from './types'

/** The admin-editable structure: which kinds of records exist, their fields and how they link. */
export interface Structure {
  types: EntityType[]
  fields: FieldDef[]
  relations: RelationType[]
  settings: Record<string, unknown>
  loading: boolean
  error: string | null
  reload: () => Promise<void>
  typeByKey: (key: string | undefined) => EntityType | undefined
  typeById: (id: string | undefined) => EntityType | undefined
  fieldsOf: (typeId: string) => FieldDef[]
  /** Relations where this type is the parent (Program -> its Components). */
  childRelations: (typeId: string) => RelationType[]
  /** Relations where this type is the child (Component -> Programs it is used on). */
  parentRelations: (typeId: string) => RelationType[]
}

const StructureContext = createContext<Structure | null>(null)

export function StructureProvider({ children }: { children: ReactNode }) {
  const [types, setTypes] = useState<EntityType[]>([])
  const [fields, setFields] = useState<FieldDef[]>([])
  const [relations, setRelations] = useState<RelationType[]>([])
  const [settings, setSettings] = useState<Record<string, unknown>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    setError(null)
    const [t, f, r, s] = await Promise.all([
      supabase.from('entity_types').select('*').order('sort'),
      supabase.from('field_defs').select('*').order('sort'),
      supabase.from('relation_types').select('*'),
      supabase.from('settings').select('*'),
    ])
    const failed = t.error || f.error || r.error || s.error
    if (failed) {
      setError(failed.message)
    } else {
      setTypes((t.data ?? []) as EntityType[])
      setFields(((f.data ?? []) as FieldDef[]).map((x) => ({ ...x, options: Array.isArray(x.options) ? x.options : [] })))
      setRelations((r.data ?? []) as RelationType[])
      setSettings(Object.fromEntries(((s.data ?? []) as Array<{ key: string; value: unknown }>).map((x) => [x.key, x.value])))
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const value = useMemo<Structure>(
    () => ({
      types,
      fields,
      relations,
      settings,
      loading,
      error,
      reload,
      typeByKey: (key) => types.find((t) => t.key === key),
      typeById: (id) => types.find((t) => t.id === id),
      fieldsOf: (typeId) => fields.filter((f) => f.entity_type_id === typeId),
      childRelations: (typeId) => relations.filter((r) => r.parent_type_id === typeId),
      parentRelations: (typeId) => relations.filter((r) => r.child_type_id === typeId),
    }),
    [types, fields, relations, settings, loading, error, reload],
  )

  return <StructureContext.Provider value={value}>{children}</StructureContext.Provider>
}

export function useStructure(): Structure {
  const ctx = useContext(StructureContext)
  if (!ctx) throw new Error('useStructure must be used inside StructureProvider')
  return ctx
}

/** The type that "Add" on the phone should create: the one that sits under another type, else the first. */
export function quickAddType(s: Structure) {
  return s.types.find((t) => s.parentRelations(t.id).length > 0) ?? s.types[0]
}
