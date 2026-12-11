import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router'
import { IconBack, IconX } from '../components/icons'
import { PhotoInput } from '../components/PhotoInput'
import { Thumb } from '../components/Thumb'
import { Button, Chip, Confirm, ErrorBox, Field, Loading, Stepper, TextInput } from '../components/ui'
import { useAuth } from '../lib/auth'
import { codeHint, createItem, displayName, errorText, getItem, listItems, parentLinks, removeLink, setLink, updateItem } from '../lib/data'
import { prepareImage, type PreparedImage } from '../lib/image'
import { deletePhoto, uploadPhoto } from '../lib/photos'
import { useStructure } from '../lib/structure'
import type { FieldDef, Item, Photo } from '../lib/types'

/** relationId -> parentId -> qty */
type Selection = Record<string, Record<string, number>>
/** relationId -> parentId -> link as stored */
type Stored = Record<string, Record<string, { linkId: string; qty: number }>>

function FieldInput({ field, value, onChange }: { field: FieldDef; value: unknown; onChange: (v: unknown) => void }) {
  const id = `f-${field.key}`
  if (field.kind === 'choice' || field.kind === 'yesno') {
    const options = field.kind === 'yesno' ? ['Yes', 'No'] : field.options
    const current = field.kind === 'yesno' ? (value === true ? 'Yes' : value === false ? 'No' : null) : value
    return (
      <Field label={field.label} hint={field.required ? undefined : '(optional)'}>
        <div className="flex flex-wrap gap-2">
          {options.map((o) => (
            <Chip
              key={o}
              selected={current === o}
              onClick={() => {
                const next = current === o ? undefined : o
                onChange(field.kind === 'yesno' ? (next === undefined ? undefined : next === 'Yes') : next)
              }}
            >
              {o}
            </Chip>
          ))}
        </div>
      </Field>
    )
  }
  return (
    <Field label={field.label} hint={field.required ? undefined : '(optional)'} htmlFor={id}>
      <TextInput
        id={id}
        inputMode={field.kind === 'number' ? 'decimal' : undefined}
        value={value === undefined || value === null ? '' : String(value)}
        onChange={(e) => {
          const raw = e.target.value
          if (field.kind === 'number') {
            const n = parseFloat(raw.replace(',', '.'))
            onChange(raw === '' ? undefined : Number.isFinite(n) ? n : raw)
          } else onChange(raw === '' ? undefined : raw)
        }}
      />
    </Field>
  )
}

function namePlaceholder(typeKey: string): string {
  if (typeKey === 'component') return 'e.g. W-clip 18 mm gray'
  if (typeKey === 'program') return 'e.g. 910B'
  return 'Name'
}

export function ItemForm() {
  const { typeKey, id } = useParams()
  const [params] = useSearchParams()
  const s = useStructure()
  const { isAdmin } = useAuth()
  const navigate = useNavigate()
  const type = s.typeByKey(typeKey)
  const fields = type ? s.fieldsOf(type.id) : []
  const parentRels = type ? s.parentRelations(type.id) : []

  const [loading, setLoading] = useState(true)
  const [existing, setExisting] = useState<Item | null>(null)
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [data, setData] = useState<Record<string, unknown>>({})
  const [pending, setPending] = useState<PreparedImage[]>([])
  const [preparing, setPreparing] = useState(false)
  const [selection, setSelection] = useState<Selection>({})
  const [stored, setStored] = useState<Stored>({})
  const [options, setOptions] = useState<Record<string, Item[]>>({})
  const [filter, setFilter] = useState('')
  const [saving, setSaving] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [photoToDelete, setPhotoToDelete] = useState<Photo | null>(null)

  const typeId = type?.id
  useEffect(() => {
    if (!typeId) return
    let alive = true
    async function load() {
      setLoading(true)
      setError(null)
      try {
        const opts: Record<string, Item[]> = {}
        for (const rel of s.parentRelations(typeId as string)) opts[rel.id] = await listItems(rel.parent_type_id)
        const sel: Selection = {}
        const st: Stored = {}
        if (id) {
          const [it, links] = await Promise.all([getItem(id), parentLinks(id)])
          if (!alive) return
          if (it) {
            setExisting(it)
            setCode(it.code ?? '')
            setName(it.name ?? '')
            setData(it.data ?? {})
          }
          for (const l of links) {
            sel[l.relation_type_id] = { ...(sel[l.relation_type_id] ?? {}), [l.parent_id]: l.qty ?? 1 }
            st[l.relation_type_id] = { ...(st[l.relation_type_id] ?? {}), [l.parent_id]: { linkId: l.id, qty: l.qty ?? 1 } }
          }
        } else {
          const parent = params.get('parent')
          const rel = params.get('rel')
          if (parent && rel) sel[rel] = { [parent]: 1 }
        }
        if (!alive) return
        setOptions(opts)
        setSelection(sel)
        setStored(st)
      } catch (e) {
        if (alive) setError(errorText(e))
      } finally {
        if (alive) setLoading(false)
      }
    }
    void load()
    return () => {
      alive = false
    }
    // s.parentRelations is stable for a given structure; typeId and id decide what to load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typeId, id])

  const backTo = useMemo(() => {
    const parent = params.get('parent')
    if (existing) return `/t/${typeKey}/${existing.id}`
    if (parent) {
      const rel = s.relations.find((r) => r.id === params.get('rel'))
      const parentType = rel ? s.typeById(rel.parent_type_id) : undefined
      if (parentType) return `/t/${parentType.key}/${parent}`
    }
    return `/t/${typeKey}`
  }, [existing, params, s, typeKey])

  if (!s.loading && !type) return <Navigate to="/" replace />
  if (!type || loading) return <Loading />
  if (id && !existing) return <ErrorBox>{error ?? 'This record does not exist any more.'}</ErrorBox>

  const t = type

  async function addFiles(files: File[]) {
    setPreparing(true)
    setError(null)
    try {
      for (const f of files) {
        const img = await prepareImage(f)
        setPending((prev) => [...prev, img])
      }
    } catch (e) {
      setError(errorText(e))
    } finally {
      setPreparing(false)
    }
  }

  function toggleParent(relId: string, parentId: string) {
    setSelection((prev) => {
      const forRel = { ...(prev[relId] ?? {}) }
      if (parentId in forRel) delete forRel[parentId]
      else forRel[parentId] = 1
      return { ...prev, [relId]: forRel }
    })
  }

  function setQty(relId: string, parentId: string, qty: number) {
    setSelection((prev) => ({ ...prev, [relId]: { ...(prev[relId] ?? {}), [parentId]: qty } }))
  }

  async function save(addAnother: boolean) {
    const c = code.trim()
    const n = name.trim()
    if (!n) {
      setError(`Type a name for this ${t.label.toLowerCase()}.`)
      document.getElementById('name')?.focus()
      return
    }
    const missing = fields.find((f) => f.required && (data[f.key] === undefined || data[f.key] === ''))
    if (missing) {
      setError(`${missing.label} is required.`)
      return
    }
    setError(null)
    setNotice(null)
    setSaving('Saving…')
    let saved: Item | null = existing
    try {
      if (saved) {
        await updateItem(saved.id, { code: c || null, name: n, data })
      } else {
        saved = await createItem({ type_id: t.id, code: c || null, name: n, data, status: isAdmin ? 'verified' : 'needs_check' })
        setExisting(saved)
      }
      const itemId = saved.id
      const nextStored: Stored = {}
      for (const rel of parentRels) {
        const chosen = selection[rel.id] ?? {}
        const before = stored[rel.id] ?? {}
        nextStored[rel.id] = {}
        for (const [pid, qty] of Object.entries(chosen)) {
          if (!before[pid] || before[pid].qty !== qty) await setLink(rel.id, pid, itemId, rel.has_qty ? qty : null)
          nextStored[rel.id][pid] = { linkId: before[pid]?.linkId ?? '', qty }
        }
        for (const [pid, link] of Object.entries(before)) {
          if (!(pid in chosen) && link.linkId) await removeLink(link.linkId)
        }
      }
      setStored(nextStored)
      const queue = [...pending]
      const startSort = saved.photos.length
      for (let i = 0; i < queue.length; i++) {
        setSaving(`Uploading photo ${i + 1} of ${queue.length}…`)
        await uploadPhoto(itemId, queue[i], startSort + i)
        URL.revokeObjectURL(queue[i].preview)
        setPending((prev) => prev.filter((p) => p !== queue[i]))
      }
      if (addAnother) {
        setExisting(null)
        setStored({})
        setCode('')
        setName('')
        setData({})
        setNotice(`Saved ${n}. Ready for the next one — ${parentRels.length ? 'the links above are kept' : 'go ahead'}.`)
        window.scrollTo({ top: 0, behavior: 'smooth' })
      } else {
        navigate(`/t/${t.key}/${itemId}`, { replace: true })
      }
    } catch (e) {
      setError(errorText(e))
    } finally {
      setSaving(null)
    }
  }

  const busy = saving !== null || preparing

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-5">
      <div className="flex items-center gap-3">
        <Link to={backTo} aria-label="Back" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-panel2 hover:bg-line">
          <IconBack />
        </Link>
        <h1 className="text-[28px] leading-tight font-extrabold">
          {existing && id ? `Edit ${displayName(existing)}` : `New ${t.label.toLowerCase()}`}
        </h1>
      </div>

      {notice && <div className="rounded-2xl bg-jade px-4 py-3 font-bold">{notice}</div>}

      <section className="flex flex-col gap-3">
        <div className="text-sm font-bold">Photos</div>
        <PhotoInput onFiles={(f) => void addFiles(f)} title={name.trim() || undefined} />
        {(pending.length > 0 || (existing?.photos.length ?? 0) > 0 || preparing) && (
          <div className="flex gap-2 overflow-x-auto pb-1">
            {existing?.photos.map((p) => (
              <div key={p.id} className="relative shrink-0">
                <Thumb photo={p} className="h-24 w-28" />
                {!p.path.startsWith('sample:') && (
                  <button
                    type="button"
                    aria-label="Delete photo"
                    onClick={() => setPhotoToDelete(p)}
                    className="absolute -top-1 -right-1 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-deep text-white"
                  >
                    <IconX size={18} />
                  </button>
                )}
              </div>
            ))}
            {pending.map((p) => (
              <div key={p.preview} className="relative shrink-0">
                <img src={p.preview} alt="New photo" className="h-24 w-28 rounded-xl bg-white object-contain" />
                <button
                  type="button"
                  aria-label="Remove new photo"
                  onClick={() => {
                    URL.revokeObjectURL(p.preview)
                    setPending((prev) => prev.filter((x) => x !== p))
                  }}
                  className="absolute -top-1 -right-1 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-deep text-white"
                >
                  <IconX size={18} />
                </button>
              </div>
            ))}
            {preparing && <div className="flex h-24 w-28 shrink-0 animate-pulse items-center justify-center rounded-xl bg-panel2 text-sm text-mute">Preparing…</div>}
          </div>
        )}
      </section>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" htmlFor="name">
          <TextInput
            id="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={namePlaceholder(t.key)}
            autoComplete="off"
            aria-required
          />
        </Field>
        <Field label={t.code_label} hint="(optional)" htmlFor="code">
          <TextInput id="code" value={code} onChange={(e) => setCode(e.target.value)} autoCapitalize="characters" autoComplete="off" />
        </Field>
      </div>

      {fields.map((f) => (
        <FieldInput key={f.id} field={f} value={data[f.key]} onChange={(v) => setData((prev) => ({ ...prev, [f.key]: v }))} />
      ))}

      {parentRels.map((rel) => {
        const parentType = s.typeById(rel.parent_type_id)
        if (!parentType) return null
        const all = options[rel.id] ?? []
        const chosen = selection[rel.id] ?? {}
        const chosenItems = all.filter((p) => p.id in chosen)
        const needle = filter.trim().toLowerCase()
        const rest = all.filter((p) => !(p.id in chosen) && (!needle || `${p.name ?? ''} ${p.code ?? ''}`.toLowerCase().includes(needle)))
        return (
          <section key={rel.id} className="flex flex-col gap-2">
            <div className="text-sm font-bold">{rel.has_qty ? `Used on ${parentType.label_plural.toLowerCase()}` : parentType.label}</div>
            {chosenItems.map((p) => (
              <div key={p.id} className="flex min-h-14 items-center gap-3 rounded-2xl bg-panel py-1 pr-1 pl-2">
                <span className="max-w-[60%] truncate rounded-full bg-white px-3 py-1.5 font-extrabold text-ground">{displayName(p)}</span>
                <span className="min-w-0 flex-1 truncate text-sm text-mute">{codeHint(p)}</span>
                {rel.has_qty && <Stepper value={chosen[p.id]} onChange={(v) => setQty(rel.id, p.id, v)} label={`quantity on ${displayName(p)}`} />}
                <button
                  type="button"
                  aria-label={`Remove ${displayName(p)}`}
                  onClick={() => toggleParent(rel.id, p.id)}
                  className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-mute hover:bg-panel2 hover:text-white"
                >
                  <IconX />
                </button>
              </div>
            ))}
            {all.length === 0 && (
              <div className="rounded-2xl border-2 border-dashed border-line px-4 py-4 text-sm text-mute">
                No {parentType.label_plural.toLowerCase()} yet.{' '}
                <Link className="font-bold text-sun-soft" to={`/t/${parentType.key}/new`}>
                  Add one first
                </Link>
                .
              </div>
            )}
            {all.length > 12 && (
              <TextInput value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={`Find a ${parentType.label.toLowerCase()}`} aria-label={`Find a ${parentType.label.toLowerCase()}`} />
            )}
            {rest.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {rest.map((p) => (
                  <Chip key={p.id} selected={false} onClick={() => toggleParent(rel.id, p.id)}>
                    + {displayName(p)}
                  </Chip>
                ))}
              </div>
            )}
          </section>
        )
      })}

      {error && <ErrorBox>{error}</ErrorBox>}
      {saving && <div className="rounded-2xl bg-azure/30 px-4 py-3 font-bold">{saving}</div>}

      <div className="flex flex-col gap-2 pt-2 sm:flex-row-reverse sm:justify-start">
        <Button variant="primary" className="h-14 text-lg sm:px-8" disabled={busy} onClick={() => void save(false)}>
          {existing && id ? 'Save changes' : `Save ${t.label.toLowerCase()}`}
        </Button>
        {!id && (
          <Button className="h-14" disabled={busy} onClick={() => void save(true)}>
            Save and add another
          </Button>
        )}
        <Button variant="ghost" className="h-14" onClick={() => navigate(backTo)}>
          Cancel
        </Button>
      </div>
      {!isAdmin && <p className="text-sm text-mute">Saved as “Needs check” until an admin verifies it.</p>}

      {photoToDelete && (
        <Confirm
          title="Delete this photo?"
          body="The photo is removed for everyone. This cannot be undone."
          confirmLabel="Delete photo"
          onClose={() => setPhotoToDelete(null)}
          onConfirm={async () => {
            const p = photoToDelete
            setPhotoToDelete(null)
            try {
              await deletePhoto(p)
              setExisting((prev) => (prev ? { ...prev, photos: prev.photos.filter((x) => x.id !== p.id) } : prev))
            } catch (e) {
              setError(errorText(e))
            }
          }}
        />
      )}
    </div>
  )
}
