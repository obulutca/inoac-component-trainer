import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { IconCheck, IconDownload, IconEdit, IconExam, IconTrash, IconTwins, IconX } from '../components/icons'
import { Thumb } from '../components/Thumb'
import { Button, Chip, Confirm, ErrorBox, Field, Loading, Modal, PageHeader, TextInput } from '../components/ui'
import { addSimilar, errorText, loadAllForQuiz } from '../lib/data'
import {
  countOperatorResults,
  deleteAttempt,
  deleteOperator,
  loadReport,
  operatorLabel,
  passMarkOf,
  updateOperator,
  type Attempt,
  type Operator,
  type ReportData,
} from '../lib/results'
import { downloadBlob, toCsv } from '../lib/sheet'
import { codeOf } from '../lib/quiz'
import { useStructure } from '../lib/structure'
import { useListView } from '../lib/useListView'
import type { Item } from '../lib/types'

type Period = '30' | '90' | 'all'
type ModeFilter = 'exam' | 'practice' | 'both'
type Answer = ReportData['answers'][number]

const PERIODS: Array<[Period, string]> = [
  ['30', 'Last 30 days'],
  ['90', 'Last 90 days'],
  ['all', 'All time'],
]
const MODES: Array<[ModeFilter, string]> = [
  ['exam', 'Exams'],
  ['practice', 'Practice'],
  ['both', 'Both'],
]
const SHOW = 30

function since(p: Period): string | null {
  if (p === 'all') return null
  return new Date(Date.now() - Number(p) * 86400000).toISOString()
}

function when(iso: string): string {
  return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

function day(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

function pct(right: number, total: number): number {
  return total ? Math.round((right * 100) / total) : 0
}

/** Admin reports: who knows which program, what people mix up, every saved result. */
export function Reports() {
  const s = useStructure()
  const passMark = passMarkOf(s.settings)
  const [report, setReport] = useState<ReportData | null>(null)
  const [{ period, mode, shown }, updateView] = useListView<{ period: Period; mode: ModeFilter; shown: number }>(
    { period: '90', mode: 'exam', shown: SHOW }, !!report,
  )
  const [items, setItems] = useState<Map<string, Item>>(new Map())
  const [pairs, setPairs] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<Attempt | null>(null)
  const [editing, setEditing] = useState<Operator | null>(null)
  const [removing, setRemoving] = useState<{ op: Operator; n: number } | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setError(null)
    try {
      const [r, all] = await Promise.all([loadReport(since(period)), loadAllForQuiz()])
      setReport(r)
      setItems(new Map(all.items.map((i) => [i.id, i])))
      setPairs(new Set(all.similar.map((p) => `${p.a_id}|${p.b_id}`)))
    } catch (e) {
      setError(errorText(e))
    }
  }, [period])

  useEffect(() => {
    void load()
  }, [load])

  const view = useMemo(() => {
    if (!report) return null
    const attempts = report.attempts.filter((a) => mode === 'both' || a.mode === mode)
    const keep = new Set(attempts.map((a) => a.id))
    const answers = report.answers.filter((x) => keep.has(x.attempt_id))
    const opById = new Map(report.operators.map((o) => [o.id, o]))
    const attemptById = new Map(attempts.map((a) => [a.id, a]))
    return { attempts, answers, opById, attemptById }
  }, [report, mode])

  if (error && !report) return <ErrorBox>{error}</ErrorBox>
  if (!report || !view) return <Loading label="Putting the reports together…" />

  const exams = view.attempts.filter((a) => a.mode === 'exam')
  const passed = exams.filter((a) => a.passed).length
  const right = view.answers.filter((a) => a.is_right).length
  const people = new Set(view.attempts.map((a) => a.operator_id)).size
  const opName = (id: string) => {
    const o = view.opById.get(id)
    return o ? operatorLabel(o) : 'Deleted operator'
  }

  async function run(fn: () => Promise<void>) {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Reports" sub="From saved exams, and from practice rounds where an operator name was typed." />
      {error && <ErrorBox>{error}</ErrorBox>}

      <div className="flex flex-wrap gap-x-5 gap-y-2">
        <div className="flex flex-wrap gap-2">
          {PERIODS.map(([p, label]) => (
            <Chip key={p} selected={period === p} onClick={() => updateView({ period: p })}>
              {label}
            </Chip>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {MODES.map(([m, label]) => (
            <Chip key={m} selected={mode === m} onClick={() => updateView({ mode: m })}>
              {label}
            </Chip>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Tile n={exams.length} label={exams.length === 1 ? 'exam' : 'exams'} />
        <Tile n={exams.length ? `${pct(passed, exams.length)}%` : '—'} label={`${passed}/${exams.length} exams passed`} />
        <Tile n={people} label={people === 1 ? 'operator' : 'operators'} />
        <Tile n={view.answers.length ? `${pct(right, view.answers.length)}%` : '—'} label={`${right}/${view.answers.length} answers right`} />
      </div>

      {view.attempts.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-3xl bg-panel px-6 py-14 text-center">
          <div className="text-xl font-extrabold">Nothing saved in this period yet</div>
          <p className="max-w-md text-mute">
            Results appear here after an exam, or after a practice round where the supervisor typed the operator&apos;s name.
          </p>
        </div>
      ) : (
        <>
          <Matrix view={view} items={items} passMark={passMark} opName={opName} />
          <MixUps
            answers={view.answers}
            items={items}
            pairs={pairs}
            busy={busy}
            onPair={(a, b) =>
              void run(async () => {
                await addSimilar(a, b, null)
                setPairs((p) => new Set([...p, a < b ? `${a}|${b}` : `${b}|${a}`]))
              })
            }
          />
          <Hardest answers={view.answers} items={items} />

          <Section
            title="Results"
            actions={
              <>
                <Button onClick={() => downloadBlob(toCsv(resultRows(view.attempts, opName)), `results-${today()}.csv`)}>
                  <IconDownload size={18} /> Results
                </Button>
                <Button
                  onClick={() => downloadBlob(toCsv(answerRows(view.answers, view.attemptById, opName)), `answers-${today()}.csv`)}
                >
                  <IconDownload size={18} /> Every answer
                </Button>
              </>
            }
          >
            <div className="flex flex-col divide-y-2 divide-ground overflow-hidden rounded-2xl bg-deep">
              {view.attempts.slice(0, shown).map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => setOpen(a)}
                  className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-left hover:bg-panel2"
                >
                  <span className="w-32 shrink-0 text-sm text-mute">{when(a.finished_at)}</span>
                  <span className="min-w-0 flex-1 basis-40 font-bold [overflow-wrap:anywhere]">{opName(a.operator_id)}</span>
                  <span className="text-sm text-mute [overflow-wrap:anywhere]">{a.scope_label ?? 'All'}</span>
                  <span className="font-extrabold tabular-nums">
                    {a.correct}/{a.total} · {pct(a.correct, a.total)}%
                  </span>
                  <ResultTag a={a} />
                </button>
              ))}
            </div>
            {view.attempts.length > shown && (
                <Button variant="ghost" className="mt-2" onClick={() => updateView({ shown: shown + SHOW })}>
                Show more ({view.attempts.length - shown} left)
              </Button>
            )}
          </Section>
        </>
      )}

      <Operators
        operators={report.operators}
        attempts={report.attempts}
        onEdit={setEditing}
        busy={busy}
        onDelete={(op) => void run(async () => {
          const n = await countOperatorResults(op.id)
          setRemoving({ op, n })
        })}
      />

      {open && (
        <AttemptDialog
          attempt={open}
          who={opName(open.operator_id)}
          answers={report.answers.filter((x) => x.attempt_id === open.id).sort((x, y) => x.seq - y.seq)}
          busy={busy}
          onClose={() => setOpen(null)}
          onDelete={() =>
            void run(async () => {
              await deleteAttempt(open.id)
              setOpen(null)
              await load()
            })
          }
        />
      )}
      {editing && (
        <OperatorDialog
          op={editing}
          others={report.operators}
          busy={busy}
          onClose={() => setEditing(null)}
          onSave={(name, badge) =>
            void run(async () => {
              await updateOperator(editing.id, name, badge)
              setEditing(null)
              await load()
            })
          }
        />
      )}
      {removing && (
        <Confirm
          title={`Delete ${operatorLabel(removing.op)}?`}
          body={
            removing.n
              ? `Across all dates, their ${removing.n} saved ${removing.n === 1 ? 'result is' : 'results are'} deleted too. This cannot be undone.`
              : 'They have no saved results across all dates. This cannot be undone.'
          }
          confirmLabel="Delete"
          busy={busy}
          onClose={() => setRemoving(null)}
          onConfirm={() =>
            void run(async () => {
              await deleteOperator(removing.op.id)
              setRemoving(null)
              await load()
            })
          }
        />
      )}
    </div>
  )
}

function today() {
  return new Date().toISOString().slice(0, 10)
}

function Tile({ n, label }: { n: ReactNode; label: string }) {
  return (
    <div className="rounded-2xl bg-panel p-4">
      <div className="text-3xl font-extrabold tabular-nums">{n}</div>
      <div className="text-sm text-mute">{label}</div>
    </div>
  )
}

function Section({ title, sub, actions, children }: { title: string; sub?: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-3xl bg-panel p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xl font-extrabold">{title}</h2>
          {sub && <p className="text-sm text-mute">{sub}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  )
}

function ResultTag({ a }: { a: Attempt }) {
  if (a.mode === 'practice') return <span className="rounded-full bg-panel2 px-2.5 py-0.5 text-xs font-bold text-mute">Practice</span>
  return a.passed ? (
    <span className="rounded-full bg-jade/25 px-2.5 py-0.5 text-xs font-bold text-jade-bright">Passed</span>
  ) : (
    <span className="rounded-full bg-rose/20 px-2.5 py-0.5 text-xs font-bold text-rose">Not passed</span>
  )
}

// ---------------------------------------------------------------------------
// Skills matrix: operators down, programs across
// ---------------------------------------------------------------------------

type View = { attempts: Attempt[]; answers: Answer[]; attemptById: Map<string, Attempt> }

const NO_PROGRAM = 'none'

function buildMatrix(view: View, items: Map<string, Item>) {
  const cols = new Map<string, string>() // key -> label
  const cells = new Map<string, { right: number; total: number }>() // op|col
  const totals = new Map<string, { right: number; total: number }>() // op
  for (const x of view.answers) {
    const a = view.attemptById.get(x.attempt_id)
    if (!a) continue
    // "Which part is this?" is not about one program: those go in their own column.
    const col = x.parent_id ?? (x.parent_label ? `label:${x.parent_label}` : NO_PROGRAM)
    const t = totals.get(a.operator_id) ?? { right: 0, total: 0 }
    t.total++
    if (x.is_right) t.right++
    totals.set(a.operator_id, t)
    const item = x.parent_id ? items.get(x.parent_id) : undefined
    cols.set(col, col === NO_PROGRAM ? 'Parts by photo' : (item ? codeOf(item) : null) || x.parent_label || '?')
    const k = `${a.operator_id}|${col}`
    const c = cells.get(k) ?? { right: 0, total: 0 }
    c.total++
    if (x.is_right) c.right++
    cells.set(k, c)
  }
  const columns = [...cols.entries()]
    .map(([key, label]) => ({ key, label }))
    .sort((a, b) => Number(a.key === NO_PROGRAM) - Number(b.key === NO_PROGRAM) || a.label.localeCompare(b.label, undefined, { numeric: true }))
  const lastExam = new Map<string, Attempt>()
  for (const a of view.attempts) {
    if (a.mode !== 'exam') continue
    const prev = lastExam.get(a.operator_id)
    if (!prev || prev.finished_at < a.finished_at) lastExam.set(a.operator_id, a)
  }
  return { columns, cells, totals, lastExam }
}

function Matrix({
  view,
  items,
  passMark,
  opName,
}: {
  view: View
  items: Map<string, Item>
  passMark: number
  opName: (id: string) => string
}) {
  const m = useMemo(() => buildMatrix(view, items), [view, items])
  const rows = [...m.totals.keys()].sort((a, b) => opName(a).localeCompare(opName(b)))
  const tone = (c: { right: number; total: number }) => {
    const p = pct(c.right, c.total)
    return p >= passMark ? 'bg-jade/30 text-jade-bright' : p >= 50 ? 'bg-sun/20 text-sun-soft' : 'bg-rose/20 text-rose'
  }

  function csv() {
    const head = ['Operator', ...m.columns.map((c) => c.label), 'All', 'Last exam']
    const body = rows.map((op) => {
      const last = m.lastExam.get(op)
      return [
        opName(op),
        ...m.columns.map((c) => {
          const cell = m.cells.get(`${op}|${c.key}`)
          return cell ? `${pct(cell.right, cell.total)}% (${cell.right}/${cell.total})` : ''
        }),
        `${pct(m.totals.get(op)!.right, m.totals.get(op)!.total)}%`,
        last ? `${day(last.finished_at)} ${last.passed ? 'Passed' : 'Not passed'}` : '',
      ]
    })
    downloadBlob(toCsv([head, ...body]), `skills-matrix-${today()}.csv`)
  }

  return (
    <Section
      title="Skills matrix"
      sub={`Share of right answers per operator and program. Green is ${passMark}% or more, yellow 50% or more, red below.`}
      actions={
        <Button onClick={csv}>
          <IconDownload size={18} /> Matrix
        </Button>
      }
    >
      <div className="overflow-x-auto rounded-2xl bg-deep">
        <table className="w-full border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 bg-deep px-3 py-2.5 text-left font-bold">Operator</th>
              {m.columns.map((c) => (
                <th key={c.key} className="px-2 py-2.5 text-center font-bold whitespace-nowrap">
                  {c.label}
                </th>
              ))}
              <th className="px-2 py-2.5 text-center font-bold">All</th>
              <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Last exam</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((op) => {
              const all = m.totals.get(op)!
              const last = m.lastExam.get(op)
              return (
                <tr key={op} className="border-t-2 border-ground">
                  <td className="sticky left-0 z-10 max-w-48 border-t-2 border-ground bg-deep px-3 py-2 font-bold [overflow-wrap:anywhere]">
                    {opName(op)}
                  </td>
                  {m.columns.map((c) => {
                    const cell = m.cells.get(`${op}|${c.key}`)
                    return (
                      <td key={c.key} className="border-t-2 border-ground px-1.5 py-1.5 text-center">
                        {cell ? (
                          <span
                            title={`${cell.right} of ${cell.total} right`}
                            className={`inline-block min-w-14 rounded-lg px-2 py-1 font-extrabold tabular-nums ${tone(cell)}`}
                          >
                            {pct(cell.right, cell.total)}%
                            <span className="ml-1 text-xs font-medium">{cell.right}/{cell.total}</span>
                          </span>
                        ) : (
                          <span className="text-mute">—</span>
                        )}
                      </td>
                    )
                  })}
                  <td className="border-t-2 border-ground px-1.5 py-1.5 text-center">
                    <span className={`inline-block min-w-14 rounded-lg px-2 py-1 font-extrabold tabular-nums ${tone(all)}`}>
                      {pct(all.right, all.total)}%
                      <span className="ml-1 text-xs font-medium">{all.right}/{all.total}</span>
                    </span>
                  </td>
                  <td className="border-t-2 border-ground px-3 py-1.5 whitespace-nowrap">
                    {last ? (
                      <span className="flex items-center gap-2">
                        <span className="text-mute">{day(last.finished_at)}</span>
                        <ResultTag a={last} />
                      </span>
                    ) : (
                      <span className="text-mute">—</span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Section>
  )
}

// ---------------------------------------------------------------------------
// What people mix up, and which parts they miss most
// ---------------------------------------------------------------------------

function MixUps({
  answers,
  items,
  pairs,
  busy,
  onPair,
}: {
  answers: Answer[]
  items: Map<string, Item>
  pairs: Set<string>
  busy: boolean
  onPair: (a: string, b: string) => void
}) {
  const list = useMemo(() => {
    const count = new Map<string, { right: string; wrong: string; n: number; rightLabel: string; wrongLabel: string }>()
    for (const x of answers) {
      if (x.is_right || !x.correct_id || !x.picked_id) continue
      const k = `${x.correct_id}|${x.picked_id}`
      const c = count.get(k) ?? { right: x.correct_id, wrong: x.picked_id, n: 0, rightLabel: x.correct_label ?? '?', wrongLabel: x.picked_label ?? '?' }
      c.n++
      count.set(k, c)
    }
    return [...count.values()].sort((a, b) => b.n - a.n).slice(0, 12)
  }, [answers])

  return (
    <Section title="Most mixed up" sub="The right answer, and what was chosen instead. Mark real look-alikes so practice trains on them.">
      {list.length === 0 ? (
        <p className="rounded-2xl bg-deep p-4 text-center text-mute">No mix-ups in this period.</p>
      ) : (
        <div className="flex flex-col divide-y-2 divide-ground overflow-hidden rounded-2xl bg-deep">
          {list.map((m) => {
            const a = items.get(m.right)
            const b = items.get(m.wrong)
            const key = m.right < m.wrong ? `${m.right}|${m.wrong}` : `${m.wrong}|${m.right}`
            const paired = pairs.has(key)
            const sameType = a && b && a.type_id === b.type_id
            return (
              <div key={`${m.right}|${m.wrong}`} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                <span className="w-12 shrink-0 text-2xl font-extrabold tabular-nums">{m.n}×</span>
                <ItemChip item={a} label={m.rightLabel} tone="right" />
                <span className="text-mute">mixed up with</span>
                <ItemChip item={b} label={m.wrongLabel} tone="wrong" />
                <span className="ml-auto">
                  {paired ? (
                    <span className="flex items-center gap-1.5 text-sm font-bold text-jade-bright">
                      <IconCheck size={16} /> Look-alikes
                    </span>
                  ) : (
                    sameType && (
                      <Button disabled={busy} onClick={() => onPair(m.right, m.wrong)}>
                        <IconTwins size={18} /> Mark as look-alikes
                      </Button>
                    )
                  )}
                </span>
              </div>
            )
          })}
        </div>
      )}
    </Section>
  )
}

function ItemChip({ item, label, tone }: { item?: Item; label: string; tone: 'right' | 'wrong' }) {
  const inner = (
    <span className="flex items-center gap-2">
      <Thumb photo={item?.photos[0]} className="h-10 w-12 shrink-0" />
      <span className={`font-extrabold [overflow-wrap:anywhere] ${tone === 'right' ? 'text-jade-bright' : 'text-rose'}`}>{item ? codeOf(item) : label}</span>
    </span>
  )
  return item ? <ItemLink item={item}>{inner}</ItemLink> : inner
}

function ItemLink({ item, children }: { item: Item; children: ReactNode }) {
  const s = useStructure()
  const type = s.typeById(item.type_id)
  return type ? (
      <Link to={`/t/${type.key}/${item.id}`} state={{ from: 'reports' }} className="hover:underline">
      {children}
    </Link>
  ) : (
    <>{children}</>
  )
}

function Hardest({ answers, items }: { answers: Answer[]; items: Map<string, Item> }) {
  const list = useMemo(() => {
    const by = new Map<string, { right: number; total: number }>()
    for (const x of answers) {
      const id = x.subject_id ?? x.correct_id
      if (!id) continue
      const c = by.get(id) ?? { right: 0, total: 0 }
      c.total++
      if (x.is_right) c.right++
      by.set(id, c)
    }
    return [...by.entries()]
      .filter(([, c]) => c.total >= 3 && c.right < c.total)
      .map(([id, c]) => ({ id, ...c, p: pct(c.right, c.total) }))
      .sort((a, b) => a.p - b.p || b.total - a.total)
      .slice(0, 8)
  }, [answers])
  if (list.length === 0) return null
  return (
    <Section title="Hardest parts" sub="Parts with the lowest share of right answers (asked at least 3 times).">
      <div className="grid gap-2 sm:grid-cols-2">
        {list.map((x) => {
          const item = items.get(x.id)
          return (
            <div key={x.id} className="flex items-center gap-3 rounded-2xl bg-deep p-2.5">
              <Thumb photo={item?.photos[0]} className="h-12 w-14 shrink-0" />
              <div className="min-w-0 flex-1">
                {item ? (
                  <ItemLink item={item}>
                    <span className="font-extrabold [overflow-wrap:anywhere]">{codeOf(item)}</span>
                  </ItemLink>
                ) : (
                  <span className="font-extrabold">Deleted record</span>
                )}
                <div className="text-sm text-mute">
                  {x.right} of {x.total} right
                </div>
              </div>
              <span className="text-xl font-extrabold text-rose tabular-nums">{x.p}%</span>
            </div>
          )
        })}
      </div>
    </Section>
  )
}

// ---------------------------------------------------------------------------
// One result in detail, operators, downloads
// ---------------------------------------------------------------------------

function AttemptDialog({
  attempt,
  who,
  answers,
  busy,
  onClose,
  onDelete,
}: {
  attempt: Attempt
  who: string
  answers: Answer[]
  busy: boolean
  onClose: () => void
  onDelete: () => void
}) {
  const [confirm, setConfirm] = useState(false)
  return (
    <Modal title={who} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <ResultTag a={attempt} />
          <span className="font-bold">
            {attempt.correct} of {attempt.total} right · {pct(attempt.correct, attempt.total)}%
          </span>
          {attempt.pass_mark !== null && <span className="text-mute">pass mark {attempt.pass_mark}%</span>}
        </div>
        <div className="text-sm text-mute">
          {when(attempt.finished_at)} · {attempt.scope_label ?? 'All'}
          {attempt.seconds ? ` · ${attempt.seconds} s per question` : ''}
          {attempt.run_by_name ? ` · run by ${attempt.run_by_name}` : ''}
        </div>
        <ol className="flex flex-col divide-y-2 divide-ground rounded-2xl bg-deep">
          {answers.map((x) => (
            <li key={x.seq} className="flex gap-2.5 px-3 py-2">
              <span
                className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${x.is_right ? 'bg-jade' : 'bg-[#b8322b]'}`}
              >
                {x.is_right ? <IconCheck size={14} /> : <IconX size={14} />}
              </span>
              <div className="min-w-0 text-sm">
                <div className="font-bold [overflow-wrap:anywhere]">{x.question}</div>
                <div className="text-mute">
                  {x.picked_label === null ? 'No answer' : `Answered ${x.picked_label}`}
                  {!x.is_right && x.correct_label ? ` · right: ${x.correct_label}` : ''}
                  {x.ms ? ` · ${Math.round(x.ms / 1000)} s` : ''}
                </div>
              </div>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap justify-between gap-2">
          <Button variant="danger" disabled={busy} onClick={() => setConfirm(true)}>
            <IconTrash size={18} /> Delete result
          </Button>
          <div className="flex flex-wrap gap-2">
            <Link
              to={`/reports/result/${attempt.id}`}
              state={{ from: 'reports' }}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl bg-azure px-4 font-bold text-white hover:brightness-110"
            >
              <IconExam size={18} /> Open report
            </Link>
            <Button onClick={onClose}>Close</Button>
          </div>
        </div>
      </div>
      {confirm && (
        <Confirm
          title="Delete this result?"
          body="It is removed from all reports. This cannot be undone."
          confirmLabel="Delete"
          busy={busy}
          onClose={() => setConfirm(false)}
          onConfirm={onDelete}
        />
      )}
    </Modal>
  )
}

function Operators({
  operators,
  attempts,
  busy,
  onEdit,
  onDelete,
}: {
  operators: Operator[]
  attempts: Attempt[]
  busy: boolean
  onEdit: (o: Operator) => void
  onDelete: (o: Operator) => void
}) {
  if (operators.length === 0) return null
  return (
    <Section title="Operators" sub="Added when their first result is saved. Fix a name or badge number here.">
      <div className="flex flex-col divide-y-2 divide-ground overflow-hidden rounded-2xl bg-deep">
        {operators.map((o) => {
          const mine = attempts.filter((a) => a.operator_id === o.id)
          return (
            <div key={o.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5 pr-1.5 pl-3">
              <span className="min-w-0 flex-1 basis-40 font-bold [overflow-wrap:anywhere]">{operatorLabel(o)}</span>
              <span className="text-sm text-mute">
                {mine.length} {mine.length === 1 ? 'result' : 'results'} in this period
              </span>
              <span className="flex">
                <button
                  type="button"
                  aria-label={`Edit ${o.name}`}
                  onClick={() => onEdit(o)}
                  className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full text-mute hover:bg-panel2 hover:text-white"
                >
                  <IconEdit size={18} />
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${o.name}`}
                  disabled={busy}
                  onClick={() => onDelete(o)}
                  className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full text-mute hover:bg-panel2 hover:text-white disabled:opacity-50"
                >
                  <IconTrash size={18} />
                </button>
              </span>
            </div>
          )
        })}
      </div>
    </Section>
  )
}

function OperatorDialog({
  op,
  others,
  busy,
  onClose,
  onSave,
}: {
  op: Operator
  others: Operator[]
  busy: boolean
  onClose: () => void
  onSave: (name: string, badge: string | null) => void
}) {
  const [name, setName] = useState(op.name)
  const [badge, setBadge] = useState(op.badge ?? '')
  const [problem, setProblem] = useState<string | null>(null)
  function save() {
    if (!name.trim()) return setProblem('Type a name.')
    const b = badge.trim().toLowerCase()
    const clash = b && others.find((o) => o.id !== op.id && (o.badge ?? '').toLowerCase() === b)
    if (clash) return setProblem(`Badge ${badge.trim()} already belongs to ${clash.name}.`)
    onSave(name, badge.trim() || null)
  }
  return (
    <Modal title="Edit operator" onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <Field label="Name" htmlFor="op-name">
          <TextInput id="op-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Badge no." hint="(optional)" htmlFor="op-badge">
          <TextInput id="op-badge" value={badge} onChange={(e) => setBadge(e.target.value)} />
        </Field>
        {problem && <ErrorBox>{problem}</ErrorBox>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function resultRows(attempts: Attempt[], opName: (id: string) => string): string[][] {
  return [
    ['Date', 'Operator', 'Mode', 'Programs', 'Right', 'Questions', 'Percent', 'Pass mark', 'Result', 'Seconds per question', 'Run by'],
    ...attempts.map((a) => [
      new Date(a.finished_at).toLocaleString('en-US'),
      opName(a.operator_id),
      a.mode === 'exam' ? 'Exam' : 'Practice',
      a.scope_label ?? 'All',
      String(a.correct),
      String(a.total),
      `${pct(a.correct, a.total)}%`,
      a.pass_mark === null ? '' : `${a.pass_mark}%`,
      a.mode === 'exam' ? (a.passed ? 'Passed' : 'Not passed') : '',
      a.seconds ? String(a.seconds) : 'Off',
      a.run_by_name ?? '',
    ]),
  ]
}

function answerRows(answers: Answer[], byId: Map<string, Attempt>, opName: (id: string) => string): string[][] {
  return [
    ['Date', 'Operator', 'Mode', 'No.', 'Question', 'Program', 'Answer given', 'Right answer', 'Right?', 'Seconds'],
    ...answers
      .map((x) => ({ x, a: byId.get(x.attempt_id) }))
      .filter((r): r is { x: Answer; a: Attempt } => !!r.a)
      .sort((p, q) => q.a.finished_at.localeCompare(p.a.finished_at) || p.x.seq - q.x.seq)
      .map(({ x, a }) => [
        new Date(a.finished_at).toLocaleString('en-US'),
        opName(a.operator_id),
        a.mode === 'exam' ? 'Exam' : 'Practice',
        String(x.seq),
        x.question,
        x.parent_label ?? '',
        x.picked_label ?? 'No answer',
        x.correct_label ?? '',
        x.is_right ? 'Yes' : 'No',
        x.ms ? String(Math.round(x.ms / 1000)) : '',
      ]),
  ]
}
