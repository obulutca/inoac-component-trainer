import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { errorText, listItems } from '../lib/data'
import type { EntityType, Item } from '../lib/types'
import { IconSearch } from './icons'
import { Thumb } from './Thumb'
import { ErrorBox, Loading, Modal, TextInput } from './ui'

/** Pick an existing record of a type, e.g. "Add component to a program". */
export function ItemPicker({
  type,
  exclude,
  title,
  onPick,
  onClose,
  footer,
}: {
  type: EntityType
  exclude: Set<string>
  title: string
  onPick: (item: Item) => void
  onClose: () => void
  footer?: ReactNode
}) {
  const [items, setItems] = useState<Item[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')

  useEffect(() => {
    listItems(type.id).then(setItems, (e) => setError(errorText(e)))
  }, [type.id])

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    return (items ?? []).filter(
      (i) => !exclude.has(i.id) && (!s || `${i.code ?? ''} ${i.name ?? ''}`.toLowerCase().includes(s)),
    )
  }, [items, q, exclude])

  return (
    <Modal title={title} onClose={onClose}>
      <div className="flex flex-col gap-3">
        <div className="relative">
          <IconSearch className="pointer-events-none absolute top-3.5 left-3 text-mute" />
          <TextInput
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={`Search ${type.code_label.toLowerCase()} or name`}
            className="pl-11"
            aria-label="Search"
          />
        </div>
        {error && <ErrorBox>{error}</ErrorBox>}
        {!items && !error && <Loading />}
        {items && shown.length === 0 && <div className="py-6 text-center text-mute">Nothing to add.</div>}
        <div className="flex flex-col gap-1">
          {shown.map((i) => (
            <button
              key={i.id}
              type="button"
              onClick={() => onPick(i)}
              className="flex cursor-pointer items-center gap-3 rounded-2xl p-2 text-left hover:bg-panel2"
            >
              <Thumb photo={i.photos[0]} className="h-12 w-16 shrink-0" />
              <div className="min-w-0">
                <div className="font-bold [overflow-wrap:anywhere]">{i.code || '—'}</div>
                <div className={`truncate text-sm ${i.name ? 'text-mute' : 'text-mute/70 italic'}`}>{i.name || 'No name'}</div>
              </div>
            </button>
          ))}
        </div>
        {footer}
      </div>
    </Modal>
  )
}
