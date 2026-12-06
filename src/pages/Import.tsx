import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { IconAlert, IconCheck, IconDownload, IconUpload, IconX } from '../components/icons'
import { Button, Chip, ErrorBox, Loading, PageHeader } from '../components/ui'
import { useAuth } from '../lib/auth'
import { errorText, importRows, loadAllForQuiz, WAITING_CHANGED, type ImportResult } from '../lib/data'
import { buildPlan, columnsFor, exportRows, templateRows, type Plan, type PlannedRow } from '../lib/importPlan'
import { downloadBlob, parseDelimited, readSheetFile, toCsv, type Rows } from '../lib/sheet'
import { useStructure } from '../lib/structure'
import type { EntityType, Item, Link as ItemLink } from '../lib/types'

const MAX_ROWS = 5000
const SHOWN = 200

/** Many records at once from Excel: one row = one program, one part and the quantity. */
export function Import() {
  const s = useStructure()
  const { isAdmin } = useAuth()
  const [relId, setRelId] = useState<string | null>(null)
  const [items, setItems] = useState<Item[] | null>(null)
  const [links, setLinks] = useState<ItemLink[]>([])
  const [pasted, setPasted] = useState('')
  const [file, setFile] = useState<{ name: string; rows: Rows } | null>(null)
  const [reading, setReading] = useState(false)
  const [update, setUpdate] = useState(false)
  const [verify, setVerify] = useState(false)
  const [onlyProblems, setOnlyProblems] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<ImportResult | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  const rel = s.relations.find((r) => r.id === relId) ?? s.relations[0]
  const P = rel ? s.typeById(rel.parent_type_id) : undefined
  const C = rel ? s.typeById(rel.child_type_id) : undefined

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

  const sheet: Rows = useMemo(() => file?.rows ?? (pasted.trim() ? parseDelimited(pasted) : []), [file, pasted])
  const tooMany = sheet.length > MAX_ROWS + 1
  const plan = useMemo(
    () => (rel && items && sheet.length && !tooMany ? buildPlan(sheet, rel, s.types, s.fields, items, links) : null),
    [rel, items, links, sheet, tooMany, s.types, s.fields],
  )

  if (s.loading || (!items && !error)) return <Loading />
  if (!rel || !P || !C)
    return (
      <div className="flex flex-col gap-5">
        <PageHeader title="Import from Excel" />
        <ErrorBox>There is no structure link to import into yet. Add one in Settings first.</ErrorBox>
      </div>
    )

  const ready = plan?.rows.filter((r) => r.row) ?? []
  const skipped = plan?.rows.filter((r) => !r.row) ?? []
  const qtyApplies = (r: PlannedRow) => !!r.qtyChange && (update || r.qtyChange.from === null)
  const counts = {
    parents: ready.filter((r) => r.newParent).length,
    children: ready.filter((r) => r.newChild).length,
    links: ready.filter((r) => r.newLink).length,
    qty: ready.filter(qtyApplies).length,
  }
  const listed = (plan?.rows ?? []).filter((r) => !onlyProblems || r.problems.length || r.warnings.length)

  function clearInput() {
    setFile(null)
    setPasted('')
    if (fileInput.current) fileInput.current.value = ''
  }

  async function onFile(f: File | undefined) {
    if (!f) return
    setError(null)
    setDone(null)
    setReading(true)
    try {
      const rows = await readSheetFile(f)
      setPasted('')
      setFile({ name: f.name, rows })
    } catch (e) {
      setError(errorText(e))
      setFile(null)
    } finally {
      setReading(false)
    }
  }

  async function run() {
    if (!rel || !ready.length) return
    setBusy(true)
    setError(null)
    try {
      const result = await importRows(rel.id, ready.map((r) => r.row!), update, verify && isAdmin)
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

  const stamp = new Date().toISOString().slice(0, 10)

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Import from Excel"
        sub={`Add many ${P.label_plural.toLowerCase()} and ${C.label_plural.toLowerCase()} at once. One row = one ${P.label.toLowerCase()}, one ${C.label.toLowerCase()}${rel.has_qty ? ' and how many' : ''}.`}
      />
      {error && <ErrorBox>{error}</ErrorBox>}
      {done && <DoneBox result={done} P={P} C={C} verified={verify && isAdmin} isAdmin={isAdmin} onClose={() => setDone(null)} />}

      {s.relations.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {s.relations.map((r) => (
            <Chip
              key={r.id}
              selected={r.id === rel.id}
              onClick={() => {
                setRelId(r.id)
                setDone(null)
              }}
            >
              {s.typeById(r.parent_type_id)?.label_plural} → {s.typeById(r.child_type_id)?.label_plural}
            </Chip>
          ))}
        </div>
      )}

      {/* 1. Columns */}
      <section className="rounded-3xl bg-panel p-4 sm:p-5">
        <Step n={1} title="Use these columns" />
        <div className="mt-3 flex flex-wrap gap-1.5">
          {columnsFor(rel, s.types, s.fields).map((c) => (
            <span key={c.key} className={`rounded-full px-3 py-1 text-sm font-bold ${c.key === 'p.code' ? 'bg-azure' : 'bg-deep'}`}>
              {c.header}
            </span>
          ))}
        </div>
        <p className="mt-3 text-sm text-mute">
          Only <b className="text-white">{P.code_label}</b> is required. Leave a cell empty if you do not know it. The first row should be the
          column names; their order does not matter. A {P.label.toLowerCase()} with several {C.label_plural.toLowerCase()} takes one row per{' '}
          {C.label.toLowerCase()}. Photos are added later on the phone.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button onClick={() => downloadBlob(toCsv(templateRows(rel, s.types, s.fields)), 'component-trainer-template.csv')}>
            <IconDownload /> Download template
          </Button>
          <Button
            disabled={!items}
            onClick={() => items && downloadBlob(toCsv(exportRows(rel, s.types, s.fields, items, links)), `component-trainer-${P.key}-${C.key}-${stamp}.csv`)}
          >
            <IconDownload /> Download current data
          </Button>
        </div>
      </section>

      {/* 2. Rows */}
      <section className="rounded-3xl bg-panel p-4 sm:p-5">
        <Step n={2} title="Add your rows" />
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <input
            ref={fileInput}
            type="file"
            accept=".xlsx,.xlsm,.csv,.tsv,.txt"
            className="hidden"
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
          <Button variant="azure" disabled={reading} onClick={() => fileInput.current?.click()}>
            <IconUpload /> {reading ? 'Reading…' : 'Choose Excel or CSV file'}
          </Button>
          {file && (
            <span className="flex min-w-0 items-center gap-2 rounded-full bg-deep py-1 pr-1 pl-3.5 text-sm font-bold">
              <span className="[overflow-wrap:anywhere]">
                {file.name} · {file.rows.length} rows
              </span>
              <button
                type="button"
                aria-label="Remove file"
                onClick={clearInput}
                className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full hover:bg-panel2"
              >
                <IconX size={16} />
              </button>
            </span>
          )}
        </div>
        {!file && (
          <>
            <label htmlFor="paste" className="mt-4 block text-sm font-bold">
              Or copy the cells in Excel and paste them here
            </label>
            <textarea
              id="paste"
              value={pasted}
              onChange={(e) => {
                setPasted(e.target.value)
                setDone(null)
              }}
              rows={6}
              spellCheck={false}
              placeholder={`${P.code_label}\t${C.code_label}${rel.has_qty ? '\tQuantity' : ''}\n910B\tCL-1001${rel.has_qty ? '\t6' : ''}`}
              className="mt-1.5 w-full rounded-xl border-2 border-line bg-deep p-3 font-mono text-sm text-white placeholder:text-mute/60 focus:border-azure focus:outline-none"
            />
            {pasted && (
              <Button variant="ghost" className="mt-1" onClick={clearInput}>
                Clear
              </Button>
            )}
          </>
        )}
        {tooMany && (
          <div className="mt-3">
            <ErrorBox>
              That is {sheet.length - 1} rows. Import at most {MAX_ROWS} rows at a time: split the sheet into smaller parts.
            </ErrorBox>
          </div>
        )}
      </section>

      {/* 3. Preview */}
      {plan && (
        <section className="rounded-3xl bg-panel p-4 sm:p-5">
          <Step n={3} title="Check and import" />

          <ColumnsFound plan={plan} />

          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
            <Count label={`New ${P.label_plural.toLowerCase()}`} n={counts.parents} />
            <Count label={`New ${C.label_plural.toLowerCase()}`} n={counts.children} />
            <Count label="New links" n={counts.links} />
            {rel.has_qty && <Count label="Quantity changes" n={counts.qty} />}
            <Count label="Rows skipped" n={skipped.length} bad />
          </div>

          <div className="mt-4 flex flex-col gap-2 rounded-2xl bg-deep p-3">
            <CheckOption
              on={update}
              onChange={setUpdate}
              label="Also change records that already exist"
              help={`Fills in or changes names, fields${rel.has_qty ? ' and quantities' : ''} from the sheet. When off, existing records stay as they are and only empty quantities are filled.`}
            />
            {isAdmin && (
              <CheckOption
                on={verify}
                onChange={setVerify}
                label="Mark new records as verified"
                help="Only if this sheet is already checked. Otherwise new records wait in Check, and practice does not use them yet."
              />
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button variant="primary" className="h-13 px-6 text-lg" disabled={busy || ready.length === 0} onClick={() => void run()}>
              <IconUpload /> {busy ? 'Importing…' : `Import ${ready.length} ${ready.length === 1 ? 'row' : 'rows'}`}
            </Button>
            {skipped.length > 0 && <span className="text-sm text-mute">Rows with a problem are skipped. Fix them in Excel and import again.</span>}
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-lg font-extrabold">Rows</h3>
            <label className="flex cursor-pointer items-center gap-2 text-sm font-bold">
              <input type="checkbox" className="h-5 w-5 accent-[#1f6fd6]" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} />
              Only rows with notes
            </label>
          </div>
          <div className="mt-2 flex flex-col divide-y-2 divide-ground rounded-2xl bg-deep">
            {listed.slice(0, SHOWN).map((r) => (
              <RowLine key={r.line} r={r} hasQty={rel.has_qty} qtyApplies={qtyApplies(r)} pLabel={P.label} cLabel={C.label} />
            ))}
            {listed.length === 0 && <div className="p-4 text-center text-mute">No rows with notes.</div>}
          </div>
          {listed.length > SHOWN && (
            <p className="mt-2 text-sm text-mute">
              Showing the first {SHOWN} of {listed.length} rows. All of them are imported.
            </p>
          )}
        </section>
      )}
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

function ColumnsFound({ plan }: { plan: Plan }) {
  const found = plan.columns.filter((c) => plan.mapping[c.key] !== undefined)
  const missing = plan.columns.filter((c) => plan.mapping[c.key] === undefined)
  if (!plan.usedHeader)
    return (
      <div className="mt-3 flex gap-2.5 rounded-2xl border-2 border-sun/60 bg-sun/10 p-3 text-sm text-sun-soft">
        <IconAlert className="mt-0.5 shrink-0" />
        <p>
          No column names found in the first row, so the columns are read in this order:{' '}
          <b>
            {plan.columns
              .filter((c) => plan.mapping[c.key] !== undefined)
              .sort((x, y) => plan.mapping[x.key]! - plan.mapping[y.key]!)
              .map((c) => c.header)
              .join(', ')}
          </b>. If that is wrong, add the column names as the first row.
        </p>
      </div>
    )
  return (
    <div className="mt-3 flex flex-col gap-1.5 text-sm">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-mute">Columns found:</span>
        {found.map((c) => (
          <span key={c.key} className="rounded-full bg-jade/25 px-2.5 py-0.5 font-bold text-jade-bright">
            {c.header}
          </span>
        ))}
      </div>
      {missing.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-mute">Not in the sheet (left as is):</span>
          {missing.map((c) => (
            <span key={c.key} className="rounded-full bg-panel2 px-2.5 py-0.5 font-bold text-mute">
              {c.header}
            </span>
          ))}
        </div>
      )}
      {plan.unknownHeaders.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-mute">Not used:</span>
          {plan.unknownHeaders.map((h, i) => (
            <span key={`${h}-${i}`} className="rounded-full bg-sun/20 px-2.5 py-0.5 font-bold text-sun-soft">
              {h}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

function Count({ label, n, bad }: { label: string; n: number; bad?: boolean }) {
  return (
    <div className={`rounded-2xl p-3 ${bad && n > 0 ? 'bg-rose/15' : 'bg-deep'}`}>
      <div className={`text-3xl font-extrabold tabular-nums ${bad && n > 0 ? 'text-rose' : ''}`}>{n}</div>
      <div className="text-sm text-mute">{label}</div>
    </div>
  )
}

function CheckOption({ on, onChange, label, help }: { on: boolean; onChange: (v: boolean) => void; label: string; help: string }) {
  return (
    <label className="flex cursor-pointer gap-3 p-1">
      <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[#1f6fd6]" checked={on} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="block font-bold">{label}</span>
        <span className="block text-sm text-mute">{help}</span>
      </span>
    </label>
  )
}

function Tag({ tone, children }: { tone: 'new' | 'change' | 'same' | 'bad' | 'warn'; children: string }) {
  const cls = {
    new: 'bg-azure/30 text-white',
    change: 'bg-sun/20 text-sun-soft',
    same: 'bg-panel2 text-mute',
    bad: 'bg-rose/20 text-rose',
    warn: 'bg-sun/20 text-sun-soft',
  }[tone]
  return <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${cls}`}>{children}</span>
}

function RowLine({ r, hasQty, qtyApplies, pLabel, cLabel }: { r: PlannedRow; hasQty: boolean; qtyApplies: boolean; pLabel: string; cLabel: string }) {
  const nothing = !r.newParent && !r.newChild && !r.newLink && !qtyApplies
  return (
    <div className="flex flex-col gap-1 px-3 py-2.5">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="w-14 shrink-0 text-xs font-bold text-mute">Line {r.line}</span>
        <span className="font-extrabold [overflow-wrap:anywhere]">{r.parentCode || '—'}</span>
        {r.childCode && (
          <>
            <span className="text-mute">→</span>
            <span className="font-extrabold [overflow-wrap:anywhere]">{r.childCode}</span>
          </>
        )}
        {hasQty && r.qty !== null && <span className="font-bold text-sun-soft">×{r.qty}</span>}
        <span className="flex flex-wrap gap-1">
          {r.row && r.newParent && <Tag tone="new">{`New ${pLabel.toLowerCase()}`}</Tag>}
          {r.row && r.newChild && <Tag tone="new">{`New ${cLabel.toLowerCase()}`}</Tag>}
          {r.row && r.newLink && r.childCode && <Tag tone="new">New link</Tag>}
          {r.row && r.qtyChange && qtyApplies && <Tag tone="change">{`Quantity ${r.qtyChange.from ?? 'empty'} → ${r.qtyChange.to}`}</Tag>}
          {r.row && r.qtyChange && !qtyApplies && <Tag tone="same">{`Keeps ${r.qtyChange.from} (sheet says ${r.qtyChange.to})`}</Tag>}
          {r.row && nothing && !r.qtyChange && <Tag tone="same">Already there</Tag>}
          {!r.row && <Tag tone="bad">Skipped</Tag>}
        </span>
      </div>
      {r.problems.map((p) => (
        <div key={p} className="flex items-start gap-1.5 pl-16 text-sm text-rose">
          <IconX size={14} className="mt-1 shrink-0" /> {p}
        </div>
      ))}
      {r.warnings.map((w) => (
        <div key={w} className="flex items-start gap-1.5 pl-16 text-sm text-sun-soft">
          <IconAlert size={14} className="mt-0.5 shrink-0" /> {w}
        </div>
      ))}
    </div>
  )
}

function DoneBox({
  result,
  P,
  C,
  verified,
  isAdmin,
  onClose,
}: {
  result: ImportResult
  P: EntityType
  C: EntityType
  verified: boolean
  isAdmin: boolean
  onClose: () => void
}) {
  const say = (n: number, one: string, many: string) => (n === 1 ? one : many)
  const parts = [
    [result.new_parents, `new ${say(result.new_parents, P.label, P.label_plural).toLowerCase()}`],
    [result.new_children, `new ${say(result.new_children, C.label, C.label_plural).toLowerCase()}`],
    [result.new_links, say(result.new_links, 'new link', 'new links')],
    [result.updated_links, say(result.updated_links, 'quantity changed', 'quantities changed')],
    [result.updated, say(result.updated, 'record changed', 'records changed')],
  ] as const
  const made = result.new_parents + result.new_children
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
        {parts.map(([n, label]) => (
          <span key={label}>
            <span className="text-2xl tabular-nums">{n}</span> {label}
          </span>
        ))}
      </div>
      {made > 0 && !verified && (
        <p className="font-medium">
          The new records wait in Check until an admin verifies them.{' '}
          {isAdmin && (
            <Link to="/check" className="font-extrabold underline">
              Open Check
            </Link>
          )}
        </p>
      )}
    </div>
  )
}
