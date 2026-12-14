import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { IconEdit, IconShieldCheck, IconTrash } from '../components/icons'
import { Thumb } from '../components/Thumb'
import { Button, Chip, Confirm, ErrorBox, Loading, PageHeader } from '../components/ui'
import { rejectItem, errorText, loadAllForQuiz, verifyItems, WAITING_CHANGED } from '../lib/data'
import { codeOf } from '../lib/quiz'
import { useStructure } from '../lib/structure'
import type { Item, Link as ItemLink } from '../lib/types'

/** Admin queue: everything an editor added or changed, to verify one by one or in bulk. */
export function Check() {
  const s = useStructure()
  const [items, setItems] = useState<Item[] | null>(null)
  const [links, setLinks] = useState<ItemLink[]>([])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [filter, setTypeId] = useState<string>('all')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [rejecting, setRejecting] = useState<string[] | null>(null)

  const load = useCallback(async () => {
    try {
      const all = await loadAllForQuiz()
      setItems(all.items)
      setLinks(all.links)
    } catch (e) {
      setError(errorText(e))
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const byId = useMemo(() => new Map((items ?? []).map((i) => [i.id, i])), [items])
  const waiting = useMemo(() => (items ?? []).filter((i) => i.status === 'needs_check'), [items])
  const typeId = waiting.some((item) => item.type_id === filter) ? filter : 'all'
  const shown = waiting.filter((i) => typeId === 'all' || i.type_id === typeId)

  async function verify(ids: string[]) {
    if (!ids.length) return
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      await verifyItems(ids)
      const done = new Set(ids)
      setItems((list) => list?.map((i) => (done.has(i.id) ? { ...i, status: 'verified' } : i)) ?? null)
      setSelected((sel) => new Set([...sel].filter((id) => !done.has(id))))
      window.dispatchEvent(new Event(WAITING_CHANGED))
      setNotice(`${ids.length} ${ids.length === 1 ? 'record' : 'records'} verified. Practice can use ${ids.length === 1 ? 'it' : 'them'} now.`)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  async function reject(ids: string[]) {
    if (!ids.length) return
    setBusy(true)
    setError(null)
    setNotice(null)
    const gone = new Set<string>()
    try {
      for (const id of ids) {
        const item = byId.get(id)
        if (!item || item.first_verified_at !== null) continue
        await rejectItem(item)
        gone.add(id)
      }
    } catch (e) {
      setError(errorText(e))
    } finally {
      if (gone.size) {
        setItems((list) => list?.filter((i) => !gone.has(i.id)) ?? null)
        setLinks((list) => list.filter((l) => !gone.has(l.parent_id) && !gone.has(l.child_id)))
        setSelected((sel) => new Set([...sel].filter((id) => !gone.has(id))))
        window.dispatchEvent(new Event(WAITING_CHANGED))
        setNotice(`${gone.size} ${gone.size === 1 ? 'record' : 'records'} rejected and deleted.`)
      }
      setRejecting(null)
      setBusy(false)
    }
  }

  function toggle(id: string) {
    setSelected((sel) => {
      const next = new Set(sel)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  if (!items && !error) return <Loading />

  const allShownSelected = shown.length > 0 && shown.every((i) => selected.has(i.id))
  const chosen = shown.filter((i) => selected.has(i.id)).map((i) => i.id)

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Check"
        sub="Records added or changed by editors wait here until an admin checks them. Practice only uses verified records."
      />
      {error && <ErrorBox>{error}</ErrorBox>}
      {notice && <div className="rounded-2xl bg-jade px-4 py-3 font-bold">{notice}</div>}

      {waiting.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-3xl bg-panel px-6 py-14 text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-jade">
            <IconShieldCheck size={32} />
          </span>
          <div className="text-xl font-extrabold">Nothing waiting</div>
          <p className="text-mute">Every record is verified.</p>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Chip selected={typeId === 'all'} onClick={() => setTypeId('all')}>
              All ({waiting.length})
            </Chip>
            {s.types.map((t) => {
              const n = waiting.filter((i) => i.type_id === t.id).length
              return n ? (
                <Chip key={t.id} selected={typeId === t.id} onClick={() => setTypeId(t.id)}>
                  {t.label_plural} ({n})
                </Chip>
              ) : null
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-deep p-3">
            <label className="flex cursor-pointer min-h-11 items-center gap-2.5 px-1 font-bold">
              <input
                type="checkbox"
                className="h-5 w-5 accent-azure"
                checked={allShownSelected}
                onChange={() =>
                  setSelected((sel) => {
                    const next = new Set(sel)
                    for (const i of shown) {
                      if (allShownSelected) next.delete(i.id)
                      else next.add(i.id)
                    }
                    return next
                  })
                }
              />
              Select all
            </label>
            {chosen.length > 0 && chosen.every((id) => byId.get(id)?.first_verified_at === null) && (
              <Button variant="danger" className="ml-auto" disabled={busy} onClick={() => setRejecting(chosen)}>
                <IconTrash /> Reject selected ({chosen.length})
              </Button>
            )}
            <Button variant="jade" disabled={busy || chosen.length === 0} onClick={() => void verify(chosen)}>
              <IconShieldCheck /> Verify selected{chosen.length ? ` (${chosen.length})` : ''}
            </Button>
          </div>

          <div className="flex flex-col gap-3">
            {shown.map((item) => (
              <WaitingCard
                key={item.id}
                item={item}
                links={links}
                byId={byId}
                checked={selected.has(item.id)}
                busy={busy}
                onToggle={() => toggle(item.id)}
                onVerify={() => void verify([item.id])}
                onReject={() => setRejecting([item.id])}
              />
            ))}
          </div>
        </>
      )}

      {rejecting && (
        <Confirm
          title={rejecting.length === 1 && byId.get(rejecting[0]) ? `Reject ${codeOf(byId.get(rejecting[0])!)}?` : `Reject ${rejecting.length} records?`}
          body={`${rejecting.length === 1 ? 'It is' : 'They are'} deleted with photos and links. This cannot be undone.`}
          confirmLabel="Reject and delete"
          busy={busy}
          onClose={() => setRejecting(null)}
          onConfirm={() => void reject(rejecting)}
        />
      )}
    </div>
  )
}

function WaitingCard({
  item,
  links,
  byId,
  checked,
  busy,
  onToggle,
  onVerify,
  onReject,
}: {
  item: Item
  links: ItemLink[]
  byId: Map<string, Item>
  checked: boolean
  busy: boolean
  onToggle: () => void
  onVerify: () => void
  onReject: () => void
}) {
  const s = useStructure()
  const type = s.typeById(item.type_id)
  const fields = s.fieldsOf(item.type_id)
  const usedOn = links.filter((l) => l.child_id === item.id)
  const holds = links.filter((l) => l.parent_id === item.id)
  const isChild = s.parentRelations(item.type_id).length > 0
  const isParent = s.childRelations(item.type_id).length > 0
  const href = `/t/${type?.key}/${item.id}`

  const warnings: string[] = []
  if (item.photos.length === 0) warnings.push('No photo')
  if (isChild && usedOn.length === 0) warnings.push('Not used anywhere')
  if (isParent && holds.length === 0) warnings.push(`No ${s.childRelations(item.type_id).map((r) => s.typeById(r.child_type_id)?.label_plural.toLowerCase()).join(' / ')}`)

  return (
    <div className={`flex flex-wrap items-start gap-3 rounded-2xl p-3 ${checked ? 'bg-panel2 ring-2 ring-azure' : 'bg-panel'}`}>
      <input
        type="checkbox"
        aria-label={`Select ${codeOf(item)}`}
        className="size-11 shrink-0 cursor-pointer accent-azure"
        checked={checked}
        onChange={onToggle}
      />
      <Link to={href} className="shrink-0">
        <Thumb photo={item.photos[0]} className="h-20 w-24" />
      </Link>
      <div className="min-w-0 flex-1 basis-48">
        <div className="text-xs font-bold tracking-wide text-mute uppercase">{type?.label}</div>
        <Link to={href} className="text-lg leading-tight font-extrabold [overflow-wrap:anywhere] hover:underline">
          {codeOf(item)}
        </Link>
        {item.code && item.code !== item.name && <div className="text-sm text-mute">{item.code}</div>}
        <div className="mt-1.5 flex flex-wrap gap-1.5 text-xs">
          {fields
            .filter((f) => item.data[f.key] !== undefined && item.data[f.key] !== '')
            .map((f) => (
              <span key={f.id} className="rounded-full bg-deep px-2 py-0.5">
                {f.label}: <b>{String(item.data[f.key] === true ? 'Yes' : item.data[f.key] === false ? 'No' : item.data[f.key])}</b>
              </span>
            ))}
          {warnings.map((w) => (
            <span key={w} className="rounded-full bg-sun/20 px-2 py-0.5 font-bold text-sun-soft">
              {w}
            </span>
          ))}
        </div>
        {usedOn.length > 0 && (
          <div className="mt-1.5 text-sm">
            <span className="text-mute">Used on </span>
            {usedOn
              .map((l) => byId.get(l.parent_id))
              .filter((p): p is Item => !!p)
              .map((p, i) => {
                const qty = usedOn.find((l) => l.parent_id === p.id)?.qty
                return (
                  <span key={p.id} className="font-bold">
                    {i > 0 ? ', ' : ''}
                    {codeOf(p)}
                    {qty ? ` ×${qty}` : ''}
                  </span>
                )
              })}
          </div>
        )}
        {holds.length > 0 && (
          <div className="mt-1.5 text-sm text-mute">
            Holds {holds.length}
            {(() => {
              const n = holds.filter((l) => byId.get(l.child_id)?.status === 'needs_check').length
              return n ? ` · ${n} of them waiting too` : ''
            })()}
          </div>
        )}
      </div>
      <div className="flex w-full gap-2 sm:w-auto sm:flex-col">
        <Button variant="jade" className="flex-1 sm:flex-none" disabled={busy} onClick={onVerify}>
          <IconShieldCheck /> Verify
        </Button>
        {item.first_verified_at === null ? (
          <Button variant="danger" className="flex-1 sm:flex-none" disabled={busy} onClick={onReject}>
            <IconTrash /> Reject
          </Button>
        ) : (
          <Link to={`${href}/edit`} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-2xl bg-panel2 px-4 font-bold sm:flex-none">
            <IconEdit /> Edit
          </Link>
        )}
      </div>
    </div>
  )
}
