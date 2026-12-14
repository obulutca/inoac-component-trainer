import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useAuth } from '../lib/auth'
import { addSimilar, byName, displayName, errorText, removeSimilar, setSimilarNote, similarOf } from '../lib/data'
import type { EntityType, Item, SimilarWithItem } from '../lib/types'
import { IconPlus, IconTwins } from './icons'
import { ItemPicker } from './ItemPicker'
import { LinkedItem, Unlink } from './LinkedItem'
import { Button, ErrorBox } from './ui'

/**
 * "Looks like" on a record page: records people mix up with this one, each with a tip on how to tell them
 * apart. Practice offers these first as wrong answers and shows the tip when someone falls for one.
 */
export function LookAlikes({ item, type }: { item: Item; type: EntityType }) {
  const { canEdit } = useAuth()
  const [pairs, setPairs] = useState<SimilarWithItem[] | null>(null)
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [picking, setPicking] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const list = await similarOf(item.id)
      list.sort((a, b) => byName(a.item, b.item))
      setPairs(list)
      setNotes(Object.fromEntries(list.map((p) => [p.id, p.note ?? ''])))
    } catch (e) {
      setError(errorText(e))
    }
  }, [item.id])

  useEffect(() => {
    void load()
  }, [load])

  async function act(fn: () => Promise<void>) {
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(errorText(e))
    }
    await load()
  }

  function saveNote(pair: SimilarWithItem) {
    const text = (notes[pair.id] ?? '').trim()
    if (text === (pair.note ?? '')) return
    void act(() => setSimilarNote(pair.id, text || null))
  }

  const list = pairs ?? []
  return (
    <section className="rounded-3xl bg-panel p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-xl font-extrabold">
            <IconTwins /> Looks like
          </h2>
          <div className="text-sm text-mute">
            {type.label_plural} people mix up with this one. Practice uses them as wrong answers first and shows your tip.
          </div>
        </div>
        {canEdit && (
          <Button onClick={() => setPicking(true)}>
            <IconPlus /> Add look-alike
          </Button>
        )}
      </div>
      {error && <ErrorBox>{error}</ErrorBox>}
      {pairs && list.length === 0 && (
        <div className="rounded-2xl border-2 border-dashed border-line px-4 py-5 text-center text-mute">None yet.</div>
      )}
      <div className="flex flex-col divide-y-2 divide-ground">
        {list.map((p) => (
          <div key={p.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center">
            <Link to={`/t/${type.key}/${p.item.id}`} className="min-w-0 flex-1">
              <LinkedItem item={p.item} />
            </Link>
            {canEdit ? (
              <div className="flex min-w-0 items-center gap-2 sm:flex-[2]">
                <textarea rows={2}
                  value={notes[p.id] ?? ''}
                  onChange={(e) => setNotes((n) => ({ ...n, [p.id]: e.target.value }))}
                  onBlur={() => saveNote(p)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      e.currentTarget.blur()
                    }
                  }}
                  placeholder="How to tell them apart, e.g. W20 has longer legs"
                  aria-label={`Tip for ${displayName(item)} and ${displayName(p.item)}`}
                  className="min-h-11 min-w-0 flex-1 rounded-xl border-2 border-line bg-deep p-2 text-white placeholder:text-mute"
                />
                <Unlink item={p.item} onConfirm={() => void act(() => removeSimilar(p.id))} />
              </div>
            ) : (
              p.note && <div className="text-sm [overflow-wrap:anywhere] sm:flex-[2]">{p.note}</div>
            )}
          </div>
        ))}
      </div>

      {picking && (
        <ItemPicker
          type={type}
          title={`What does ${displayName(item)} look like?`}
          exclude={new Set([item.id, ...list.map((p) => p.item.id)])}
          onClose={() => setPicking(false)}
          onPick={(other) => {
            setPicking(false)
            void act(() => addSimilar(item.id, other.id, null))
          }}
        />
      )}
    </section>
  )
}
