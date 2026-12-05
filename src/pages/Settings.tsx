import { useEffect, useState } from 'react'
import { Button, Confirm, ErrorBox, PageHeader } from '../components/ui'
import { countSamples, deleteSampleData, errorText } from '../lib/data'
import { useStructure } from '../lib/structure'

function Toggle({ label, help, on, disabled }: { label: string; help: string; on: boolean; disabled?: boolean }) {
  return (
    <div className="flex items-center gap-4 py-3">
      <div className="min-w-0 flex-1">
        <div className="font-bold">{label}</div>
        <div className="text-sm text-mute">{help}</div>
      </div>
      <span
        role="switch"
        aria-checked={on}
        aria-disabled={disabled}
        aria-label={label}
        className={`relative h-8 w-14 shrink-0 rounded-full ${on ? 'bg-jade' : 'bg-line'} ${disabled ? 'opacity-60' : ''}`}
      >
        <span className={`absolute top-1 h-6 w-6 rounded-full bg-white transition ${on ? 'left-7' : 'left-1'}`} />
      </span>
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

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Settings" />
      {error && <ErrorBox>{error}</ErrorBox>}

      <section className="rounded-3xl bg-panel p-5">
        <h2 className="text-xl font-extrabold">Modes</h2>
        <div className="divide-y-2 divide-ground">
          <Toggle label="Practice" help="Always on. Questions are made from verified records." on disabled />
          <Toggle label="Exam" help="Scored tests with an operator name. Built later, starts switched off." on={s.settings.exam_enabled === true} disabled />
          <Toggle label="Reports" help="Skills matrix and most-confused parts. Built later, starts switched off." on={s.settings.reports_enabled === true} disabled />
        </div>
      </section>

      <section className="rounded-3xl bg-panel p-5">
        <h2 className="text-xl font-extrabold">Structure</h2>
        <p className="mt-1 text-mute">What kinds of records exist and how they connect. Editing this here comes in a later step.</p>
        <div className="mt-4 flex flex-col gap-3">
          {s.types.map((t) => (
            <div key={t.id} className="rounded-2xl bg-deep p-4">
              <div className="text-lg font-extrabold">{t.label_plural}</div>
              <div className="mt-1 text-sm text-mute">
                Fields: {t.code_label}, Name
                {s.fieldsOf(t.id).map((f) => `, ${f.label}${f.kind === 'choice' ? ` (${f.options.join(' / ')})` : ''}`)}
              </div>
              {s.childRelations(t.id).map((r) => (
                <div key={r.id} className="mt-1 text-sm text-mute">
                  Holds: {s.typeById(r.child_type_id)?.label_plural}
                  {r.has_qty ? ', with quantity' : ''}
                </div>
              ))}
            </div>
          ))}
        </div>
      </section>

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
