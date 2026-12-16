import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { OperatorField } from '../components/OperatorField'
import { Thumb } from '../components/Thumb'
import { IconAlert, IconPlay } from '../components/icons'
import { Chip, ErrorBox, Loading, PageHeader } from '../components/ui'
import { errorText, loadAllForQuiz } from '../lib/data'
import { codeOf, prepareQuizData, readiness, type QuizData } from '../lib/quiz'
import { passMarkOf, type Mode, type OperatorInput } from '../lib/results'
import { useStructure } from '../lib/structure'

const TIMES = [0, 10, 20, 30]

const MODES = {
  practice: { counts: [5, 10, 20], count: 10, store: 'ct.practice', title: 'Practice', start: 'Start practice' },
  exam: { counts: [10, 20, 30], count: 20, store: 'ct.exam', title: 'Exam', start: 'Start exam' },
} as const

interface Choice {
  scope: string[]
  count: number
  seconds: number
}

function loadChoice(mode: Mode): Choice {
  const m = MODES[mode]
  const defaultTime = mode === 'exam' ? 20 : 0
  try {
    const c = JSON.parse(localStorage.getItem(m.store) ?? '{}') as Partial<Choice>
    return {
      scope: Array.isArray(c.scope) ? c.scope : [],
      count: (m.counts as readonly number[]).includes(c.count ?? 0) ? c.count! : m.count,
      seconds: TIMES.includes(c.seconds ?? -1) ? c.seconds! : defaultTime,
    }
  } catch {
    return { scope: [], count: m.count, seconds: defaultTime }
  }
}

/** What Play needs to know about who is answering (kept out of the address bar). */
export interface PlayState {
  operator?: OperatorInput
}

export function Practice() {
  return <RoundStart key="practice" mode="practice" />
}

export function Exam() {
  return <RoundStart key="exam" mode="exam" />
}

/** Start screen: the supervisor picks what to ask, then hands the screen to the operator. */
function RoundStart({ mode }: { mode: Mode }) {
  const s = useStructure()
  const navigate = useNavigate()
  const m = MODES[mode]
  const exam = mode === 'exam'
  const askOperator = exam || s.settings.reports_enabled === true
  const [data, setData] = useState<QuizData | null>(null)
  const [waiting, setWaiting] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [choice, setChoice] = useState<Choice>(() => loadChoice(mode))
  const [operator, setOperator] = useState<OperatorInput>({ name: '', badge: '' })
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    if (s.loading) return
    let alive = true
    loadAllForQuiz()
      .then(({ items, links, similar }) => {
        if (!alive) return
        setData(prepareQuizData(s.types, s.fields, s.relations, items, links, similar))
        setWaiting(items.filter((i) => i.status !== 'verified').length)
      })
      .catch((e) => alive && setError(errorText(e)))
    return () => {
      alive = false
    }
  }, [s.loading, s.types, s.fields, s.relations])

  // Forget programs that no longer exist or have nothing on them.
  const ready = useMemo(() => {
    if (!data) return null
    const all = readiness(data, [])
    const valid = new Set(all?.parents.map((p) => p.id) ?? [])
    const scope = choice.scope.filter((id) => valid.has(id))
    return { all, scope, now: readiness(data, scope, Math.max(...m.counts)) }
  }, [data, choice.scope, m.counts])

  useEffect(() => {
    localStorage.setItem(m.store, JSON.stringify(choice))
  }, [choice, m.store])

  if (error) return <ErrorBox>{error}</ErrorBox>
  if (!data || !ready) return <Loading label="Getting questions ready…" />

  const { all, scope, now } = ready
  const possible = now?.possible ?? 0

  function toggle(id: string) {
    setChoice((c) => {
      const set = new Set(c.scope.filter((x) => all?.parents.some((p) => p.id === x)))
      if (set.has(id)) set.delete(id)
      else set.add(id)
      return { ...c, scope: [...set] }
    })
  }

  const named = !!(operator.name.trim() || operator.badge.trim())

  function start() {
    if (exam && !named) {
      setProblem("Type the operator's name first.")
      return
    }
    const params = new URLSearchParams({ n: String(choice.count), t: String(choice.seconds) })
    if (scope.length) params.set('p', scope.join(','))
    if (exam) params.set('m', 'exam')
    const state: PlayState = askOperator && named ? { operator } : {}
    navigate(`/play?${params.toString()}`, { state })
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <PageHeader
        title={m.title}
        sub={
          exam
            ? `Type who is taking it, choose what to ask, then hand the screen over. Right or wrong is shown only at the end. Pass mark: ${passMarkOf(s.settings)}%.`
            : 'Choose what to practise, then hand the screen to the operator and press Start. Questions are made from verified records.'
        }
      />

      {!all ? (
        <ErrorBox>Practice needs a structure where one record type holds another (for example Program → Component).</ErrorBox>
      ) : (
        <section className="flex flex-col gap-5 rounded-3xl bg-panel p-4 sm:p-6">
          {askOperator && (
            <OperatorField
              value={operator}
              required={exam}
              onChange={(v) => {
                setOperator(v)
                setProblem(null)
              }}
            />
          )}

          <div className="flex flex-col gap-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <div className="font-extrabold">{all.parentLabel}</div>
              <div className="text-sm text-mute">{scope.length ? `${scope.length} chosen` : 'All'}</div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Chip selected={scope.length === 0} onClick={() => setChoice((c) => ({ ...c, scope: [] }))}>
                All
              </Chip>
              {all.parents.map((p, i) => data.photoOnly.has(p.type_id) ? (
                <button key={p.id} type="button" aria-label={`Photo ${i + 1}`} aria-pressed={scope.includes(p.id)}
                  onClick={() => toggle(p.id)} className={`rounded-2xl border-4 ${scope.includes(p.id) ? 'border-azure' : 'border-line'}`}>
                  <Thumb photo={p.photos[0]} className="h-16 w-24" />
                </button>
              ) : (
                <Chip key={p.id} selected={scope.includes(p.id)} onClick={() => toggle(p.id)}>
                  {codeOf(p)}
                </Chip>
              ))}
            </div>
            {all.parents.length === 0 && (
              <p className="text-sm text-mute">No verified {all.parentLabel.toLowerCase()} with parts on them yet.</p>
            )}
          </div>

          <div className="grid gap-5 sm:grid-cols-2">
            <div className="flex flex-col gap-2.5">
              <div className="font-extrabold">Questions</div>
              <div className="flex flex-wrap gap-2">
                {m.counts.map((n) => (
                  <Chip key={n} selected={choice.count === n} onClick={() => setChoice((c) => ({ ...c, count: n }))}>
                    {n}
                  </Chip>
                ))}
              </div>
            </div>
            <div className="flex flex-col gap-2.5">
              <div className="font-extrabold">Time per question</div>
              <div className="flex flex-wrap gap-2">
                {TIMES.map((t) => (
                  <Chip key={t} selected={choice.seconds === t} onClick={() => setChoice((c) => ({ ...c, seconds: t }))}>
                    {t === 0 ? (exam ? 'Off' : 'No timer') : `${t} s`}
                  </Chip>
                ))}
              </div>
            </div>
          </div>

          {problem && <ErrorBox>{problem}</ErrorBox>}
          <button
            type="button"
            onClick={start}
            disabled={possible === 0}
            className="flex h-16 w-full cursor-pointer items-center justify-center gap-3 rounded-2xl bg-coral text-xl font-extrabold transition hover:bg-coral-deep disabled:cursor-not-allowed disabled:opacity-50"
          >
            <IconPlay size={26} /> {m.start}
          </button>

          <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-sm text-mute">
            <span>
              {now?.children ?? 0} {all.childLabel.toLowerCase()} on {scope.length ? 'these' : 'all'}{' '}
              {all.parentLabel.toLowerCase()} · {now?.childrenWithPhoto ?? 0} with photos
            </span>
          </div>
        </section>
      )}

      {all && possible === 0 && (
        <Notice>
          Not enough verified records to make questions yet. Check the links and add missing photos.
        </Notice>
      )}
      {all && possible > 0 && possible < choice.count && (
        <Notice>
          Only {possible} different questions can be made from {scope.length ? 'these' : 'the'} {all.parentLabel.toLowerCase()} right now,
          so the {exam ? 'exam' : 'round'} will be shorter. More {all.childLabel.toLowerCase()} and photos make more questions.
        </Notice>
      )}
      {waiting > 0 && (
        <p className="px-1 text-sm text-mute">
          {waiting} {waiting === 1 ? 'record is' : 'records are'} waiting for a check and {waiting === 1 ? 'is' : 'are'} not used
          in {exam ? 'exams' : 'practice'} yet.
        </p>
      )}
    </div>
  )
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="flex gap-3 rounded-2xl border-2 border-sun/60 bg-sun/10 p-4 text-sun-soft">
      <IconAlert className="mt-0.5 shrink-0" />
      <p>{children}</p>
    </div>
  )
}
