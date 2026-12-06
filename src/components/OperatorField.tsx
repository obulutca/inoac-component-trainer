import { useEffect, useMemo, useState } from 'react'
import { listOperators, operatorLabel, type Operator, type OperatorInput } from '../lib/results'
import { TextInput } from './ui'

/**
 * Who is answering: name and badge number, typed by the supervisor. People who took a test before are
 * offered as they type, so the same person is not saved twice under slightly different names.
 */
export function OperatorField({
  value,
  onChange,
  required,
}: {
  value: OperatorInput
  onChange: (v: OperatorInput) => void
  required: boolean
}) {
  const [known, setKnown] = useState<Operator[]>([])

  useEffect(() => {
    listOperators().then(setKnown, () => setKnown([]))
  }, [])

  const matches = useMemo(() => {
    const q = value.name.trim().toLowerCase()
    const b = value.badge.trim().toLowerCase()
    if (!q && !b) return []
    const exact = known.find((o) => o.name.toLowerCase() === q && (o.badge ?? '').toLowerCase() === b)
    if (exact) return []
    return known
      .filter((o) => (q && o.name.toLowerCase().includes(q)) || (b && (o.badge ?? '').toLowerCase().includes(b)))
      .slice(0, 6)
  }, [known, value])

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <div className="font-extrabold">Operator</div>
        <div className="text-sm text-mute">{required ? 'Required' : 'Optional: fill in to save this round for reports'}</div>
      </div>
      <div className="grid gap-2 sm:grid-cols-[2fr_1fr]">
        <TextInput
          aria-label="Operator name"
          placeholder="Name"
          autoComplete="off"
          value={value.name}
          onChange={(e) => onChange({ ...value, name: e.target.value })}
        />
        <TextInput
          aria-label="Badge number"
          placeholder="Badge no. (if any)"
          autoComplete="off"
          value={value.badge}
          onChange={(e) => onChange({ ...value, badge: e.target.value })}
        />
      </div>
      {matches.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-mute">Did you mean</span>
          {matches.map((o) => (
            <button
              key={o.id}
              type="button"
              onClick={() => onChange({ name: o.name, badge: o.badge ?? '' })}
              className="min-h-9 cursor-pointer rounded-full bg-panel2 px-3 text-sm font-bold hover:bg-line"
            >
              {operatorLabel(o)}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
