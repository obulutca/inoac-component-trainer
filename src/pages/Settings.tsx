import { useEffect, useState } from 'react'
import { StructureEditor } from '../components/StructureEditor'
import { Button, Confirm, ErrorBox, PageHeader, TextInput } from '../components/ui'
import { countSamples, deleteSampleData, errorText } from '../lib/data'
import { passMarkOf, setSetting } from '../lib/results'
import { useStructure } from '../lib/structure'

function Toggle({
  label,
  help,
  on,
  disabled,
  onChange,
}: {
  label: string
  help: string
  on: boolean
  disabled?: boolean
  onChange?: (on: boolean) => void
}) {
  return (
    <div className="flex items-center gap-4 py-3">
      <div className="min-w-0 flex-1">
        <div className="font-bold">{label}</div>
        <div className="text-sm text-mute">{help}</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        disabled={disabled || !onChange}
        onClick={() => onChange?.(!on)}
        className={`relative h-8 w-14 shrink-0 cursor-pointer rounded-full transition disabled:cursor-default ${on ? 'bg-jade' : 'bg-line'} ${
          disabled ? 'opacity-60' : ''
        }`}
      >
        <span className={`absolute top-1 h-6 w-6 rounded-full bg-white transition-all ${on ? 'left-7' : 'left-1'}`} />
      </button>
    </div>
  )
}

/** Pass mark for exams, saved when the field is left. */
function PassMark({ value, disabled, onSave }: { value: number; disabled: boolean; onSave: (n: number) => void }) {
  const [text, setText] = useState(String(value))
  useEffect(() => setText(String(value)), [value])
  function commit() {
    const n = Math.round(Number(text))
    if (!Number.isFinite(n) || n < 1 || n > 100) return setText(String(value))
    if (n !== value) onSave(n)
  }
  return (
    <div className="flex items-center gap-4 py-3 pl-4">
      <label htmlFor="pass-mark" className="min-w-0 flex-1">
        <span className="block font-bold">Pass mark</span>
        <span className="block text-sm text-mute">Share of right answers needed to pass an exam.</span>
      </label>
      <div className="flex shrink-0 items-center gap-1.5">
        <TextInput
          id="pass-mark"
          type="number"
          inputMode="numeric"
          min={1}
          max={100}
          value={text}
          disabled={disabled}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          className="h-11 w-20 text-center font-bold"
        />
        <span className="font-bold">%</span>
      </div>
    </div>
  )
}

export function Settings() {
  const s = useStructure()
  const [samples, setSamples] = useState<number | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  useEffect(() => {
    countSamples().then(setSamples, () => setSamples(null))
  }, [])

  async function change(key: 'exam_enabled' | 'reports_enabled' | 'exam_pass_mark', value: boolean | number) {
    setBusy(true)
    setError(null)
    try {
      await setSetting(key, value)
    } catch (e) {
      setError(errorText(e))
    } finally {
      await s.reload()
      setBusy(false)
    }
  }
  const examOn = s.settings.exam_enabled === true
  const reportsOn = s.settings.reports_enabled === true

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Settings" />
      {error && <ErrorBox>{error}</ErrorBox>}

      <section className="rounded-3xl bg-panel p-5">
        <h2 className="text-xl font-extrabold">Modes</h2>
        <div className="divide-y-2 divide-ground">
          <Toggle label="Practice" help="Always on. Questions are made from verified records." on disabled />
          <Toggle
            label="Exam"
            help="A test with the operator's name. They see right or wrong only at the end, and the result is saved."
            on={examOn}
            disabled={busy}
            onChange={(on) => void change('exam_enabled', on)}
          />
          {examOn && <PassMark value={passMarkOf(s.settings)} disabled={busy} onSave={(n) => void change('exam_pass_mark', n)} />}
          <Toggle
            label="Reports"
            help="For admins: who knows which program, the parts people mix up most, and every exam result. Practice can then be saved with an operator name too."
            on={reportsOn}
            disabled={busy}
            onChange={(on) => void change('reports_enabled', on)}
          />
        </div>
      </section>

      <StructureEditor />

      <section className="rounded-3xl bg-panel p-5">
        <h2 className="text-xl font-extrabold">Sample data</h2>
        <p className="mt-1 text-mute">
          Records starting with DEMO- are examples. Delete them before real use.
          {samples !== null && ` ${samples} sample record${samples === 1 ? '' : 's'} right now.`}
        </p>
        {done && <div className="mt-3 rounded-2xl bg-jade px-4 py-3 font-bold">{done}</div>}
        <Button variant="danger" className="mt-4" disabled={!samples} onClick={() => setConfirm(true)}>
          Delete sample data
        </Button>
      </section>

      {confirm && (
        <Confirm
          title="Delete all sample data?"
          body="Every DEMO- record, its photos and its links are removed for everyone. Your own records stay. This cannot be undone."
          confirmLabel="Delete sample data"
          busy={busy}
          onClose={() => setConfirm(false)}
          onConfirm={async () => {
            setBusy(true)
            setError(null)
            try {
              const n = await deleteSampleData()
              setDone(`Deleted ${n} sample record${n === 1 ? '' : 's'}.`)
              setSamples(0)
            } catch (e) {
              setError(errorText(e))
            } finally {
              setBusy(false)
              setConfirm(false)
            }
          }}
        />
      )}
    </div>
  )
}
