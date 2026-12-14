import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router'
import { useListView } from '../lib/useListView'
import { IconCamera, IconPlus, IconSearch } from '../components/icons'
import { PhotoRound } from '../components/PhotoRound'
import { Thumb } from '../components/Thumb'
import { Button, Chip, ErrorBox, Loading, PageHeader, SamplePill, StatusPill, TextInput } from '../components/ui'
import { useAuth } from '../lib/auth'
import { childCounts, codeHint, displayName, errorText, listItems } from '../lib/data'
import { useStructure } from '../lib/structure'
import type { Item, Status } from '../lib/types'

export function ItemList() {
  const location = useLocation()
  return <RecordList key={`${location.pathname}|${location.key}`} />
}

function RecordList() {
  const { typeKey } = useParams()
  const s = useStructure()
  const { canEdit } = useAuth()
  const navigate = useNavigate()
  const type = s.typeByKey(typeKey)
  const choiceField = type ? s.fieldsOf(type.id).find((f) => f.kind === 'choice') : undefined
  const childRel = type ? s.childRelations(type.id)[0] : undefined
  const childType = childRel ? s.typeById(childRel.child_type_id) : undefined

  const [items, setItems] = useState<Item[] | null>(null)
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [error, setError] = useState<string | null>(null)
  const [{ q, status, kind, noPhoto }, updateView] = useListView(
    { q: '', status: 'all' as 'all' | Status, kind: null as string | null, noPhoto: false }, !!items,
  )
  const [round, setRound] = useState<Item[] | null>(null)
  const [reload, setReload] = useState(0)

  const typeId = type?.id
  const childRelId = childRel?.id
  useEffect(() => {
    if (!typeId) return
    setItems(null)
    setError(null)
    listItems(typeId).then(setItems, (e) => setError(errorText(e)))
    if (childRelId) childCounts(childRelId).then(setCounts, () => setCounts({}))
    else setCounts({})
  }, [typeId, childRelId])

  useEffect(() => {
    if (typeId && reload) listItems(typeId).then(setItems, (e) => setError(errorText(e)))
  }, [typeId, reload])

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return (items ?? []).filter((i) => {
      if (status !== 'all' && i.status !== status) return false
      if (kind && choiceField && i.data[choiceField.key] !== kind) return false
      if (noPhoto && i.photos.length > 0) return false
      if (needle && !`${i.code ?? ''} ${i.name ?? ''}`.toLowerCase().includes(needle)) return false
      return true
    })
  }, [items, q, status, kind, noPhoto, choiceField])

  if (!s.loading && !type) return <Navigate to="/" replace />
  if (!type) return <Loading />

  const needsCheck = (items ?? []).filter((i) => i.status === 'needs_check').length
  const missing = (items ?? []).filter((i) => !i.is_sample && i.photos.length === 0).length
  const roundItems = shown.filter((i) => !i.is_sample && i.photos.length === 0)

  return (
    <div>
      <PageHeader
        title={type.label_plural}
        sub={items ? `${items.length} total${needsCheck ? ` · ${needsCheck} need check` : ''}` : ' '}
        actions={
          canEdit && (
            <Button variant="primary" onClick={() => navigate(`/t/${type.key}/new`)}>
              <IconPlus /> New {type.label.toLowerCase()}
            </Button>
          )
        }
      />

      <div className="mb-4 flex flex-col gap-3">
        <div className="relative max-w-md">
          <IconSearch className="pointer-events-none absolute top-3.5 left-3 text-mute" />
          <TextInput
            value={q}
          onChange={(e) => updateView({ q: e.target.value })}
            placeholder={`Search name or ${type.code_label.toLowerCase()}`}
            aria-label={`Search ${type.label_plural}`}
            className="pl-11"
          />
        </div>
        <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
        <Chip selected={status === 'all'} onClick={() => updateView({ status: 'all' })}>All</Chip>
        <Chip selected={status === 'needs_check'} onClick={() => updateView({ status: 'needs_check' })}>Needs check</Chip>
        <Chip selected={status === 'verified'} onClick={() => updateView({ status: 'verified' })}>Verified</Chip>
          {missing > 0 && (
          <Chip selected={noPhoto} onClick={() => updateView({ noPhoto: !noPhoto })}>
              No photo ({missing})
            </Chip>
          )}
          {choiceField && <span className="mx-1 w-px shrink-0 self-stretch bg-line" />}
          {choiceField?.options.map((o) => (
          <Chip key={o} selected={kind === o} onClick={() => updateView({ kind: kind === o ? null : o })}>
              {o}
            </Chip>
          ))}
        </div>
      </div>

      {canEdit && roundItems.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl bg-panel p-3">
          <div className="min-w-0 flex-1">
            <div className="font-extrabold">
              {roundItems.length} {roundItems.length === 1 ? type.label.toLowerCase() : type.label_plural.toLowerCase()} without a photo
            </div>
            <div className="text-sm text-mute">The camera goes through them one by one. Take a photo or skip.</div>
          </div>
          <Button variant="azure" className="h-12" onClick={() => setRound(roundItems)}>
            <IconCamera /> Take photos
          </Button>
        </div>
      )}
      {round && (
        <PhotoRound
          items={round}
          onClose={() => {
            setRound(null)
            setReload((n) => n + 1)
          }}
        />
      )}

      {error && <ErrorBox>{error}</ErrorBox>}
      {!items && !error && <Loading />}

      {items && items.length === 0 && (
        <div className="rounded-3xl bg-panel px-6 py-12 text-center">
          <div className="text-xl font-extrabold">No {type.label_plural.toLowerCase()} yet</div>
          <p className="mt-2 text-mute">Add the first one with a photo. It takes less than a minute.</p>
          {canEdit && (
            <Button variant="primary" className="mt-5" onClick={() => navigate(`/t/${type.key}/new`)}>
              <IconPlus /> New {type.label.toLowerCase()}
            </Button>
          )}
        </div>
      )}

      {items && items.length > 0 && shown.length === 0 && <div className="py-10 text-center text-mute">Nothing matches.</div>}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {shown.map((i) => (
          <Link
            key={i.id}
            to={`/t/${type.key}/${i.id}`}
              state={{ from: 'records' }}
            className="flex min-w-0 flex-col gap-2 rounded-2xl bg-panel p-2 transition hover:bg-panel2"
          >
            <Thumb photo={i.photos[0]} className="aspect-[4/3] w-full" />
            <div className="flex min-w-0 flex-col gap-1 px-1 pb-1">
              <div className="text-lg leading-tight font-extrabold [overflow-wrap:anywhere]">{displayName(i)}</div>
              {codeHint(i) && <div className="truncate text-sm text-mute">{codeHint(i)}</div>}
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                {choiceField && typeof i.data[choiceField.key] === 'string' && (
                  <span className="text-xs font-bold text-white/90">{String(i.data[choiceField.key])}</span>
                )}
                {childType && (
                  <span className="text-xs font-bold text-white/90">
                    {counts[i.id] ?? 0} {(counts[i.id] ?? 0) === 1 ? childType.label.toLowerCase() : childType.label_plural.toLowerCase()}
                  </span>
                )}
                <span className="ml-auto flex gap-1">
                  {i.is_sample && <SamplePill />}
                  <StatusPill status={i.status} />
                </span>
              </div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  )
}
