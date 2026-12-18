import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { IconAlert, IconCheck, IconDownload, IconUpload, IconX } from '../components/icons'
import { Button, ErrorBox, Loading, PageHeader } from '../components/ui'
import { useAuth } from '../lib/auth'
import { errorText, importWorkbook, loadAllForQuiz, WAITING_CHANGED } from '../lib/data'
import {
  importPayload,
  planImport,
  planSummary,
  readFlatSources,
  readWorkbookSources,
  type ImportResult,
  type Plan,
  type PlanRecord,
  type Sources,
} from '../lib/importPlan'
import { deliverFile as downloadFile } from '../lib/deliver'
import { displayName } from '../lib/names'
import { parseDelimited, readSheetFile, readWorkbook } from '../lib/sheet'
import { useStructure } from '../lib/structure'
import type { Item, Link as ItemLink } from '../lib/types'
import { buildWorkbook, workbookFileName, workbookModel } from '../lib/workbook'

const SHOWN = 150

/** Many records at once: download the Excel file, fill it in, upload it, check the preview, import. */
export function Import() {
  const s = useStructure()
  const { isAdmin } = useAuth()
  const [items, setItems] = useState<Item[] | null>(null)
  const [links, setLinks] = useState<ItemLink[]>([])
  const [sources, setSources] = useState<{ file: string; src: Sources } | null>(null)
  const [pasted, setPasted] = useState('')
  const [reading, setReading] = useState(false)
  const [making, setMaking] = useState(false)
  // A made file the phone did not take yet (iPhone allows the share sheet only right after a tap).
  const [made, setMade] = useState<{ file: File; items: Item[]; links: ItemLink[] } | null>(null)
  const [applyChanges, setApplyChanges] = useState(false)
  const [verify, setVerify] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<ImportResult | null>(null)
  const [over, setOver] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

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

  const structure = useMemo(() => ({ types: s.types, fields: s.fields, relations: s.relations }), [s.types, s.fields, s.relations])
  const paste = useMemo(() => {
    try {
      return { src: pasted.trim() ? readFlatSources(parseDelimited(pasted), structure) : null }
    } catch (e) {
      return { error: errorText(e) }
    }
  }, [pasted, structure])
  const src = sources?.src ?? paste.src
  const plan = useMemo(() => (src && items ? planImport(src, structure, items, links, isAdmin) : null), [src, structure, items, links, isAdmin])

  if (s.loading || (!items && !error)) return <Loading />

  const model = workbookModel(structure)

  // Never share a file made from older data.
  const readyFile = made && made.items === items && made.links === links ? made.file : null

  async function download() {
    if (!items) return
    setMaking(true)
    setError(null)
    try {
      // With a ready file nothing is awaited before the share, so the tap still counts.
      const file = readyFile ?? new File([await buildWorkbook(structure, { items, links })], workbookFileName(), {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
      const delivered = await downloadFile(file)
      setMade(delivered ? null : { file, items, links })
    } catch (e) {
      setError(`The Excel file could not be made. ${errorText(e)}`)
    } finally {
      setMaking(false)
    }
  }

  async function onFile(f: File | undefined) {
    if (!f || reading || busy) return
    setApplyChanges(false)
    setError(null)
    setDone(null)
    setReading(true)
    try {
      const name = f.name.toLowerCase()
      let src: Sources
      if (name.endsWith('.xlsx') || name.endsWith('.xlsm')) {
        const book = await readWorkbook(f)
        src = readWorkbookSources(book, structure, isAdmin)
        if (!src.read.length) {
          // Not the app's file: read the first sheet as a simple list (program, component, quantity).
          const rows = book[0].rows.filter((r) => r.some(Boolean))
          src = readFlatSources(rows, structure, book[0].name)
          src.notices.unshift(`This is not the app's Excel file, so the first sheet was read as a list: one row = one ${model.find((m) => m.kind === 'link')?.name.toLowerCase() ?? 'record'} line.`)
        }
      } else {
        src = readFlatSources(await readSheetFile(f), structure, f.name)
      }
      setPasted('')
      setSources({ file: f.name, src })
    } catch (e) {
      setError(errorText(e))
      setSources(null)
    } finally {
      setReading(false)
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  function clearInput() {
    setSources(null)
    setApplyChanges(false)
    setPasted('')
  }

  async function run(p: Plan) {
    setBusy(true)
    setError(null)
    try {
      const result = await importWorkbook(importPayload(p, applyChanges, verify && isAdmin))
      setDone(result)
      clearInput()
      window.dispatchEvent(new Event(WAITING_CHANGED))
      await s.reload()
      await load()
      window.scrollTo(0, 0)
    } catch (e) {
      setError(`Nothing was imported. ${errorText(e)}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Import from Excel" sub="Add or update many records at once. Nothing changes in the app until you press Import." />
      {(error || paste.error) && <ErrorBox>{error || paste.error}</ErrorBox>}
      {done && <DoneBox result={done} verified={verify && isAdmin} isAdmin={isAdmin} items={items ?? []} onClose={() => setDone(null)} />}

      <section className="rounded-3xl bg-panel p-4 sm:p-5">
        <Step n={1} title="Download the Excel file" />
        <p className="mt-2 text-mute">
          It has a sheet for each kind ({model.filter((m) => m.kind === 'type').map((m) => m.name).join(', ')})
          {model.some((m) => m.kind === 'link') && ` and ${model.filter((m) => m.kind === 'link').map((m) => `"${m.name}"`).join(', ')}`}, with
          what is already in the app. The first sheet, <b className="text-white">Start here</b>, explains each step and shows whether the file is ready.
        </p>
        <Button variant="azure" className="mt-3 h-13 px-5 text-lg" disabled={making || !items} onClick={() => void download()}>
          <IconDownload /> {making ? 'Preparing…' : readyFile ? 'Save Excel file' : 'Download Excel file'}
        </Button>
      </section>

      <section className="rounded-3xl bg-panel p-4 sm:p-5">
        <Step n={2} title="Fill it in" />
        <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-mute">
          <li>
            Type in the <span className="rounded bg-[#fff6cc] px-1.5 font-bold text-[#1f2433]">yellow</span> cells. Every row needs a name; everything else is
            optional.
          </li>
          <li>Pick from the drop-down lists so names match exactly. The Check column says if a row has a problem.</li>
          <li>Photos come later, in the app.</li>
        </ul>
      </section>

      <section
        className={`rounded-3xl p-4 transition sm:p-5 ${over ? 'bg-panel2 ring-4 ring-sun/60' : 'bg-panel'}`}
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          void onFile(e.dataTransfer.files?.[0])
        }}
      >
        <Step n={3} title="Upload the filled-in file" />
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <input ref={fileInput} type="file" accept=".xlsx,.xlsm,.csv,.tsv,.txt" className="hidden" onChange={(e) => void onFile(e.target.files?.[0])} />
          <Button variant="primary" className="h-13 px-5 text-lg" disabled={reading} onClick={() => fileInput.current?.click()}>
            <IconUpload /> {reading ? 'Reading…' : 'Choose file'}
          </Button>
          <span className="hidden text-sm text-mute sm:inline">or drop it here</span>
          {sources && (
            <span className="flex min-w-0 items-center gap-2 rounded-full bg-deep py-1 pr-1 pl-3.5 text-sm font-bold">
              <span className="[overflow-wrap:anywhere]">{sources.file}</span>
              <button type="button" aria-label="Remove file" onClick={clearInput} className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full hover:bg-panel2">
                <IconX size={16} />
              </button>
            </span>
          )}
        </div>
        {!sources && (
          <details className="mt-4" open={!!pasted}>
            <summary className="cursor-pointer text-sm font-bold text-mute">Or paste rows copied from Excel (program, component, quantity)</summary>
            <textarea
              value={pasted}
              onChange={(e) => {
                setApplyChanges(false)
                setPasted(e.target.value)
                setDone(null)
              }}
              rows={5}
              spellCheck={false}
              placeholder={'Program\tComponent\tQuantity\n910B\tW-clip 18 mm gray\t6'}
              className="mt-2 w-full rounded-xl border-2 border-line bg-deep p-3 font-mono text-sm text-white placeholder:text-mute/60 focus:border-azure focus:outline-none"
            />
          </details>
        )}
      </section>

      {plan && !reading && <Preview plan={plan} applyChanges={applyChanges} setApplyChanges={setApplyChanges} verify={verify} setVerify={setVerify} isAdmin={isAdmin} busy={busy} onRun={() => void run(plan)} />}
    </div>
  )
}

function Step({ n, title }: { n: number; title: string }) {
  return (
    <h2 className="flex items-center gap-2.5 text-xl font-extrabold">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sun text-base text-[#241a00]">{n}</span>
      {title}
    </h2>
  )
}

export function Preview({
  plan,
  applyChanges,
  setApplyChanges,
  verify,
  setVerify,
  isAdmin,
  busy,
  onRun,
}: {
  plan: Plan
  applyChanges: boolean
  setApplyChanges: (v: boolean) => void
  verify: boolean
  setVerify: (v: boolean) => void
  isAdmin: boolean
  busy: boolean
  onRun: () => void
}) {
  const sum = planSummary(plan, applyChanges)
  const payload = importPayload(plan, applyChanges, false)
  const work = payload.records.length + payload.links.length + payload.fields.length + payload.options.length
  const newFields = plan.newFields.filter((f) => payload.fields.some((x) => x.type_id === f.type.id && x.key === f.key))
  const newOptions = plan.newOptions.filter((o) => payload.options.some((x) => x.field_id === o.field.id && x.option === o.option))
  const byType = new Map<string, { label: string; n: number }>()
  for (const r of sum.newRecords) {
    const x = byType.get(r.type.id) ?? { label: '', n: 0 }
    x.n++
    x.label = (x.n === 1 ? r.type.label : r.type.label_plural).toLowerCase()
    byType.set(r.type.id, x)
  }
  const sheetOrder = (name: string) => {
    const i = plan.read.findIndex((r) => r.sheet === name)
    return i < 0 ? 99 : i
  }
  const order = (a: { sheet: string; line: number }, b: { sheet: string; line: number }) => sheetOrder(a.sheet) - sheetOrder(b.sheet) || a.line - b.line
  const problemRows: Array<{ sheet: string; line: number; title: string; msgs: string[] }> = [
    ...plan.records.filter((r) => r.problems.length).map((r) => ({ sheet: r.sheet, line: r.line, title: r.name || '(no name)', msgs: r.problems })),
    ...plan.links
      .filter((l) => !l.fromColumn && l.problems.length)
      .map((l) => ({ sheet: l.sheet, line: l.line, title: `${l.parentText || '—'} → ${l.childText || '—'}`, msgs: l.problems })),
  ].sort(order)
  const warnRows: Array<{ sheet: string; line: number; title: string; msgs: string[] }> = [
    ...plan.records.filter((r) => !r.problems.length && r.warnings.length).map((r) => ({ sheet: r.sheet, line: r.line, title: r.name, msgs: r.warnings })),
    ...plan.links
      .filter((l) => !l.fromColumn && !l.problems.length && l.warnings.length)
      .map((l) => ({ sheet: l.sheet, line: l.line, title: `${l.parentText} → ${l.childText}`, msgs: l.warnings })),
  ].sort(order)
  const changeRows: Array<{ sheet: string; line: number; title: string; msgs: string[] }> = [
    ...sum.changed.map((r) => ({ sheet: r.sheet, line: r.line, title: r.match ? displayName(r.match) : r.name, msgs: r.changes })),
    ...plan.links
      .filter((l) => !l.fromColumn && !l.problems.length && l.action === 'change')
      .map((l) => ({ sheet: l.sheet, line: l.line, title: `${l.parentText} → ${l.childText}`, msgs: l.changes })),
  ].sort(order)

  return (
    <section className="rounded-3xl bg-panel p-4 sm:p-5">
      <Step n={4} title="Check and import" />
      {plan.read.length > 0 && (
        <p className="mt-2 text-sm text-mute">
          Read: {plan.read.map((r) => `${r.sheet} (${r.rows} ${r.rows === 1 ? 'row' : 'rows'})`).join(' · ')}
        </p>
      )}
      {plan.notices.map((n) => (
        <Note key={n} tone="warn">
          {n}
        </Note>
      ))}

      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Count label={[...byType.values()].map((x) => `${x.n} ${x.label}`).join(', ') || 'nothing new'} n={sum.newRecords.length} title="New" />
        <Count label={`${sum.newLinks} new · ${sum.changedLinks} changed`} n={sum.newLinks + sum.changedLinks} title="Links" />
        <Count label={`${sum.same} already the same`} n={changeRows.length} title="Changes" />
        <Count label="rows are left out" n={sum.rowsWithProblems} title="Problems" bad />
      </div>

      {(newFields.length > 0 || newOptions.length > 0) && (
        <div className="mt-4 rounded-2xl border-2 border-azure/60 bg-azure/10 p-3">
          <div className="font-extrabold">Also added to the app</div>
          <ul className="mt-1 flex flex-col gap-0.5 text-sm">
            {newFields.map((f) => (
              <li key={`${f.type.id}-${f.key}`}>
                New column <b>{f.label}</b> for {f.type.label_plural.toLowerCase()} ({f.kind === 'yesno' ? 'yes / no' : f.kind}, {f.rows} {f.rows === 1 ? 'row' : 'rows'})
              </li>
            ))}
            {newOptions.map((o) => (
              <li key={`${o.field.id}-${o.option}`}>
                New choice <b>{o.option}</b> in {o.type.label} {o.field.label} ({o.rows} {o.rows === 1 ? 'row' : 'rows'})
              </li>
            ))}
          </ul>
          <p className="mt-1 text-sm text-mute">Change or remove them later in Settings › Structure.</p>
        </div>
      )}

      {problemRows.length > 0 && (
        <RowList title={`Problems (${problemRows.length})`} tone="bad" rows={problemRows} hint="These rows are left out. Fix them in Excel and upload the file again, or import the rest now." />
      )}
      {changeRows.length > 0 && (
        <div className="mt-4">
          <RowList title={`Changes to what is already in the app (${changeRows.length})`} tone="change" rows={changeRows} />
          <label className="mt-2 flex cursor-pointer gap-3 rounded-2xl bg-deep p-3">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[#1f6fd6]" checked={applyChanges} onChange={(e) => setApplyChanges(e.target.checked)} />
            <span>
              <span className="block font-bold">Update existing records</span>
              <span className="block text-sm text-mute">
                {applyChanges ? 'These changes will be applied on import.' :
                  `${changeRows.length} ${changeRows.length === 1 ? 'change' : 'changes'} held. Turn on “Update existing records” to apply them.`}
              </span>
            </span>
          </label>
        </div>
      )}
      {warnRows.length > 0 && <RowList title={`Notes (${warnRows.length})`} tone="warn" rows={warnRows} hint="These rows are imported." />}
      {sum.newRecords.length > 0 && <NewList records={sum.newRecords} />}

      {isAdmin && sum.newRecords.length > 0 && (
        <label className="mt-4 flex cursor-pointer gap-3 rounded-2xl bg-deep p-3">
          <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[#1f6fd6]" checked={verify} onChange={(e) => setVerify(e.target.checked)} />
          <span>
            <span className="block font-bold">Mark new records as verified</span>
            <span className="block text-sm text-mute">Only if this file is already checked. Otherwise new records wait in Check, and practice does not use them yet.</span>
          </span>
        </label>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button variant="primary" className="h-14 px-7 text-lg" disabled={busy || work === 0} onClick={onRun}>
          <IconUpload /> {busy ? 'Importing…' : work === 0 && changeRows.length && !applyChanges ? 'Changes held' : work === 0 ? 'Nothing to import' : sum.rowsWithProblems ? 'Import the rest' : 'Import'}
        </Button>
        {work === 0 && !changeRows.length && !sum.rowsWithProblems && <span className="text-sm text-mute">Everything in the file is already in the app.</span>}
      </div>
    </section>
  )
}

function Note({ tone, children }: { tone: 'warn' | 'bad'; children: ReactNode }) {
  return (
    <div className={`mt-3 flex gap-2.5 rounded-2xl border-2 p-3 text-sm ${tone === 'bad' ? 'border-rose/60 bg-rose/10 text-rose' : 'border-sun/60 bg-sun/10 text-sun-soft'}`}>
      <IconAlert className="mt-0.5 shrink-0" />
      <p>{children}</p>
    </div>
  )
}

function Count({ title, n, label, bad }: { title: string; n: number; label: string; bad?: boolean }) {
  return (
    <div className={`rounded-2xl p-3 ${bad && n > 0 ? 'bg-rose/15' : 'bg-deep'}`}>
      <div className="text-sm font-bold">{title}</div>
      <div className={`text-3xl font-extrabold tabular-nums ${bad && n > 0 ? 'text-rose' : ''}`}>{n}</div>
      <div className="text-sm text-mute [overflow-wrap:anywhere]">{label}</div>
    </div>
  )
}

function RowList({ title, tone, rows, hint }: { title: string; tone: 'bad' | 'change' | 'warn'; rows: Array<{ sheet: string; line: number; title: string; msgs: string[] }>; hint?: string }) {
  const color = tone === 'bad' ? 'text-rose' : 'text-sun-soft'
  return (
    <div className="mt-4">
      <h3 className={`text-lg font-extrabold ${tone === 'bad' ? 'text-rose' : ''}`}>{title}</h3>
      {hint && <p className="text-sm text-mute">{hint}</p>}
      <div className="mt-2 flex flex-col divide-y-2 divide-ground rounded-2xl bg-deep">
        {rows.slice(0, SHOWN).map((r) => (
          <div key={`${r.sheet}-${r.line}-${r.title}`} className="flex flex-col gap-0.5 px-3 py-2.5">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-xs font-bold text-mute">
                {r.sheet} · row {r.line}
              </span>
              <span className="font-extrabold [overflow-wrap:anywhere]">{r.title}</span>
            </div>
            {r.msgs.map((m) => (
              <div key={m} className={`flex items-start gap-1.5 text-sm ${color}`}>
                {tone === 'bad' ? <IconX size={14} className="mt-1 shrink-0" /> : <IconAlert size={14} className="mt-0.5 shrink-0" />} {m}
              </div>
            ))}
          </div>
        ))}
      </div>
      {rows.length > SHOWN && <p className="mt-1 text-sm text-mute">Showing the first {SHOWN} of {rows.length}.</p>}
    </div>
  )
}

function NewList({ records }: { records: PlanRecord[] }) {
  return (
    <details className="mt-4">
      <summary className="cursor-pointer font-bold">Show what is new ({records.length})</summary>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {records.slice(0, 400).map((r) => (
          <span key={`${r.type.id}-${r.line}-${r.name}`} className="rounded-full bg-deep px-3 py-1 text-sm">
            <span className="text-mute">{r.type.label}:</span> <b>{r.name}</b>
            {r.code && <span className="text-mute"> · {r.code}</span>}
          </span>
        ))}
      </div>
    </details>
  )
}

function DoneBox({ result, verified, isAdmin, items, onClose }: { result: ImportResult; verified: boolean; isAdmin: boolean; items: Item[]; onClose: () => void }) {
  const parts: Array<[number, string, string]> = [
    [result.new_records, 'new record', 'new records'],
    [result.updated_records, 'record changed', 'records changed'],
    [result.new_links, 'new link', 'new links'],
    [result.updated_links, 'quantity changed', 'quantities changed'],
    [result.removed_links, 'old link removed', 'old links removed'],
    [result.new_fields, 'new column', 'new columns'],
    [result.new_options, 'new choice', 'new choices'],
  ]
  const s = useStructure()
  const noPhoto = s.types
    .map((t) => ({ t, n: items.filter((i) => i.type_id === t.id && !i.is_sample && i.photos.length === 0).length }))
    .filter((x) => x.n > 0)
  return (
    <div role="status" className="flex flex-col gap-2 rounded-3xl bg-[#0b7a4c] p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <h2 className="flex items-center gap-2 text-xl font-extrabold">
          <IconCheck /> Imported
        </h2>
        <button type="button" aria-label="Close" onClick={onClose} className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full hover:bg-black/20">
          <IconX size={18} />
        </button>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 font-bold">
        {parts
          .filter(([n]) => n > 0)
          .map(([n, one, many]) => (
            <span key={one}>
              <span className="text-2xl tabular-nums">{n}</span> {n === 1 ? one : many}
            </span>
          ))}
        {parts.every(([n]) => n === 0) && <span>Nothing needed to change.</span>}
      </div>
      {result.new_records > 0 && !verified && (
        <p className="font-medium">
          The new records wait in Check until an admin verifies them.{' '}
          {isAdmin && (
            <Link to="/check" className="font-extrabold underline">
              Open Check
            </Link>
          )}
        </p>
      )}
      {noPhoto.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 font-medium">
          <span>Next: photos.</span>
          {noPhoto.map(({ t, n }) => (
            <Link key={t.id} to={`/t/${t.key}`} className="rounded-full bg-black/25 px-3 py-1.5 font-extrabold hover:bg-black/40">
              {n} {n === 1 ? t.label.toLowerCase() : t.label_plural.toLowerCase()} without a photo ›
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}

