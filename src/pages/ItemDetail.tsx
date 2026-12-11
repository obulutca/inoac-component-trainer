import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { IconBack, IconCheck, IconEdit, IconPlus, IconTrash, IconX } from '../components/icons'
import { ItemPicker } from '../components/ItemPicker'
import { LookAlikes } from '../components/LookAlikes'
import { PhotoInput } from '../components/PhotoInput'
import { Thumb } from '../components/Thumb'
import { Button, Confirm, ErrorBox, Loading, SamplePill, StatusPill, Stepper } from '../components/ui'
import { useAuth } from '../lib/auth'
import {
  byName,
  childLinks,
  codeHint,
  deleteItem,
  displayName,
  errorText,
  getItem,
  parentLinks,
  removeLink,
  setLink,
  setLinkQty,
  updateItem,
  WAITING_CHANGED,
} from '../lib/data'
import { prepareImage } from '../lib/image'
import { deletePhoto, uploadPhoto } from '../lib/photos'
import { useStructure } from '../lib/structure'
import type { EntityType, Item, LinkWithItem, RelationType } from '../lib/types'

function fieldText(v: unknown): string {
  if (v === true) return 'Yes'
  if (v === false) return 'No'
  if (v === undefined || v === null || v === '') return '—'
  return String(v)
}

export function ItemDetail() {
  const { typeKey, id } = useParams()
  const s = useStructure()
  const { canEdit, isAdmin } = useAuth()
  const navigate = useNavigate()
  const type = s.typeByKey(typeKey)

  const [item, setItem] = useState<Item | null | undefined>(undefined)
  const [children, setChildren] = useState<LinkWithItem[]>([])
  const [parents, setParents] = useState<LinkWithItem[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [photoIdx, setPhotoIdx] = useState(0)
  const [confirm, setConfirm] = useState<null | 'item' | 'photo'>(null)
  const [picker, setPicker] = useState<null | { rel: RelationType; other: EntityType; side: 'child' | 'parent' }>(null)
  const timers = useRef<Record<string, number>>({})

  const load = useCallback(async () => {
    if (!id) return
    try {
      const [it, ch, pa] = await Promise.all([getItem(id), childLinks(id), parentLinks(id)])
      setItem(it)
      setChildren(ch)
      setParents(pa)
    } catch (e) {
      setError(errorText(e))
      setItem((prev) => (prev === undefined ? null : prev))
    }
  }, [id])

  useEffect(() => {
    setItem(undefined)
    setPhotoIdx(0)
    void load()
  }, [load])

  if (item === undefined || !type) return <Loading />
  if (item === null)
    return (
      <div className="flex flex-col gap-4">
        {error ? <ErrorBox>{error}</ErrorBox> : <div className="text-mute">This record does not exist any more.</div>}
        <Link to={`/t/${typeKey}`} className="font-bold text-sun-soft">
          Back to the list
        </Link>
      </div>
    )

  const current = item
  const photo = current.photos[Math.min(photoIdx, current.photos.length - 1)]
  const fields = s.fieldsOf(type.id)

  async function run(label: string, fn: () => Promise<void>) {
    setError(null)
    setBusy(label)
    try {
      await fn()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(null)
      await load()
      window.dispatchEvent(new Event(WAITING_CHANGED))
    }
  }

  function addPhotos(files: File[]) {
    void run('Uploading…', async () => {
      for (let i = 0; i < files.length; i++) {
        setBusy(`Uploading photo ${i + 1} of ${files.length}…`)
        const img = await prepareImage(files[i])
        await uploadPhoto(current.id, img, current.photos.length + i)
        URL.revokeObjectURL(img.preview)
      }
      setPhotoIdx(current.photos.length)
    })
  }

  function changeQty(link: LinkWithItem, qty: number, side: 'child' | 'parent') {
    const update = (list: LinkWithItem[]) => list.map((l) => (l.id === link.id ? { ...l, qty } : l))
    if (side === 'child') setChildren(update)
    else setParents(update)
    window.clearTimeout(timers.current[link.id])
    timers.current[link.id] = window.setTimeout(() => {
      setLinkQty(link.id, qty).catch((e) => {
        setError(errorText(e))
        void load()
      })
    }, 400)
  }

  function section(rel: RelationType, side: 'child' | 'parent') {
    const other = s.typeById(side === 'child' ? rel.child_type_id : rel.parent_type_id)
    if (!other) return null
    const links = (side === 'child' ? children : parents)
      .filter((l) => l.relation_type_id === rel.id)
      .sort((a, b) => byName(a.item, b.item))
    const total = links.reduce((sum, l) => sum + (l.qty ?? 0), 0)
    const title = side === 'child' || !rel.has_qty ? other.label_plural : `Used on ${other.label_plural.toLowerCase()}`
    return (
      <section key={`${rel.id}-${side}`} className="rounded-3xl bg-panel p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-extrabold">{title}</h2>
            <div className="text-sm text-mute">
              {links.length} {links.length === 1 ? other.label.toLowerCase() : other.label_plural.toLowerCase()}
              {rel.has_qty && side === 'child' && links.length > 0 && ` · ${total} pieces in total`}
            </div>
          </div>
          {canEdit && (
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => setPicker({ rel, other, side })}>
                <IconPlus /> Add {side === 'child' ? 'existing' : `to ${other.label.toLowerCase()}`}
              </Button>
              {side === 'child' && (
                <Button variant="primary" onClick={() => navigate(`/t/${other.key}/new?parent=${current.id}&rel=${rel.id}`)}>
                  <IconPlus /> New {other.label.toLowerCase()}
                </Button>
              )}
            </div>
          )}
        </div>
        {links.length === 0 && <div className="rounded-2xl border-2 border-dashed border-line px-4 py-6 text-center text-mute">None yet.</div>}
        <div className="flex flex-col divide-y-2 divide-ground">
          {links.map((l) => (
            <div key={l.id} className="flex items-center gap-3 py-2">
              <Link to={`/t/${other.key}/${l.item.id}`} className="flex min-w-0 flex-1 items-center gap-3">
                <Thumb photo={l.item.photos[0]} className="h-12 w-16 shrink-0" />
                <div className="min-w-0">
                  <div className="font-extrabold [overflow-wrap:anywhere]">{displayName(l.item)}</div>
                  {codeHint(l.item) && <div className="truncate text-sm text-mute">{codeHint(l.item)}</div>}
                </div>
              </Link>
              {rel.has_qty &&
                (canEdit ? (
                  <Stepper value={l.qty ?? 0} onChange={(v) => changeQty(l, v, side)} label={`quantity of ${displayName(l.item)}`} />
                ) : (
                  <span className="text-lg font-extrabold whitespace-nowrap">× {l.qty ?? 0}</span>
                ))}
              {canEdit && (
                <button
                  type="button"
                  aria-label={`Remove ${displayName(l.item)}`}
                  onClick={() => void run('Removing…', () => removeLink(l.id))}
                  className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-mute hover:bg-panel2 hover:text-white"
                >
                  <IconX />
                </button>
              )}
            </div>
          ))}
        </div>
      </section>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <Link to={`/t/${type.key}`} className="inline-flex min-h-11 items-center gap-1 self-start font-bold text-mute hover:text-white">
        <IconBack size={20} /> {type.label_plural}
      </Link>

      {error && <ErrorBox>{error}</ErrorBox>}
      {busy && <div className="rounded-2xl bg-azure/30 px-4 py-3 font-bold">{busy}</div>}

      <div className="grid gap-5 md:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <div className="flex flex-col gap-3">
          <Thumb photo={photo} large className="aspect-[4/3] w-full rounded-3xl" />
          {current.photos.length > 1 && (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {current.photos.map((p, i) => (
                <button
                  key={p.id}
                  type="button"
                  aria-label={`Photo ${i + 1}`}
                  onClick={() => setPhotoIdx(i)}
                  className={`shrink-0 cursor-pointer rounded-xl border-[3px] ${p.id === photo?.id ? 'border-azure' : 'border-transparent'}`}
                >
                  <Thumb photo={p} className="h-14 w-18" />
                </button>
              ))}
            </div>
          )}
          {canEdit && (
            <div className="flex flex-col gap-2">
              <PhotoInput onFiles={addPhotos} compact title={displayName(current)} />
              {photo && !photo.path.startsWith('sample:') && (
                <Button variant="ghost" className="self-start text-mute" onClick={() => setConfirm('photo')}>
                  <IconTrash size={18} /> Delete this photo
                </Button>
              )}
            </div>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <div>
            <div className="text-sm font-bold text-mute">{type.label}</div>
            <h1 className="text-[34px] leading-tight font-extrabold break-words sm:text-[42px]">{displayName(current)}</h1>
            {current.code && (
              <div className="text-lg">
                <span className="text-mute">{type.code_label}:</span> <b>{current.code}</b>
              </div>
            )}
            <div className="mt-2 flex flex-wrap gap-1.5">
              <StatusPill status={current.status} />
              {current.is_sample && <SamplePill />}
            </div>
          </div>

          {fields.length > 0 && (
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-2 rounded-2xl bg-panel p-4">
              {fields.map((f) => (
                <div key={f.id} className="contents">
                  <dt className="text-mute">{f.label}</dt>
                  <dd className="font-bold">{fieldText(current.data[f.key])}</dd>
                </div>
              ))}
            </dl>
          )}

          <div className="flex flex-wrap gap-2">
            {canEdit && (
              <Button onClick={() => navigate(`/t/${type.key}/${current.id}/edit`)}>
                <IconEdit size={20} /> Edit
              </Button>
            )}
            {isAdmin && current.status === 'needs_check' && (
              <Button variant="jade" onClick={() => void run('Saving…', () => updateItem(current.id, { status: 'verified' }))}>
                <IconCheck size={20} /> Mark verified
              </Button>
            )}
            {isAdmin && current.status === 'verified' && (
              <Button variant="ghost" onClick={() => void run('Saving…', () => updateItem(current.id, { status: 'needs_check' }))}>
                Send back to check
              </Button>
            )}
            {isAdmin && (
              <Button variant="danger" onClick={() => setConfirm('item')}>
                <IconTrash size={20} /> Delete
              </Button>
            )}
          </div>
          {!isAdmin && canEdit && current.status === 'needs_check' && (
            <p className="text-sm text-mute">An admin checks new and changed records before they are used in practice.</p>
          )}
        </div>
      </div>

      {s.childRelations(type.id).map((rel) => section(rel, 'child'))}
      {s.parentRelations(type.id).map((rel) => section(rel, 'parent'))}
      <LookAlikes key={current.id} item={current} type={type} />

      {picker && (
        <ItemPicker
          type={picker.other}
          title={picker.side === 'child' ? `Add ${picker.other.label.toLowerCase()} to ${displayName(current)}` : `Add to ${picker.other.label.toLowerCase()}`}
          exclude={
            new Set(
              (picker.side === 'child' ? children : parents)
                .filter((l) => l.relation_type_id === picker.rel.id)
                .map((l) => l.item.id),
            )
          }
          onClose={() => setPicker(null)}
          onPick={(other) => {
            const { rel, side } = picker
            setPicker(null)
            void run('Adding…', () =>
              side === 'child'
                ? setLink(rel.id, current.id, other.id, rel.has_qty ? 1 : null)
                : setLink(rel.id, other.id, current.id, rel.has_qty ? 1 : null),
            )
          }}
        />
      )}

      {confirm === 'photo' && photo && (
        <Confirm
          title="Delete this photo?"
          body="The photo is removed for everyone. This cannot be undone."
          confirmLabel="Delete photo"
          busy={busy !== null}
          onClose={() => setConfirm(null)}
          onConfirm={() => {
            setConfirm(null)
            setPhotoIdx(0)
            void run('Deleting…', () => deletePhoto(photo))
          }}
        />
      )}

      {confirm === 'item' && (
        <Confirm
          title={`Delete ${displayName(current)}?`}
          body={`The ${type.label.toLowerCase()}, its photos and its links are removed for everyone. This cannot be undone.`}
          confirmLabel="Delete"
          busy={busy !== null}
          onClose={() => setConfirm(null)}
          onConfirm={async () => {
            setBusy('Deleting…')
            try {
              await deleteItem(current)
              navigate(`/t/${type.key}`, { replace: true })
            } catch (e) {
              setError(errorText(e))
              setBusy(null)
              setConfirm(null)
            }
          }}
        />
      )}
    </div>
  )
}
