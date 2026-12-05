import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { IconAlert, IconPlay } from '../components/icons'
import { Chip, ErrorBox, Loading, PageHeader } from '../components/ui'
import { errorText, loadAllForQuiz } from '../lib/data'
import { codeOf, prepareQuizData, readiness, type QuizData } from '../lib/quiz'
import { useStructure } from '../lib/structure'

const COUNTS = [5, 10, 20]
const TIMES = [0, 10, 20, 30]
const STORE = 'ct.practice'

interface Choice {
  scope: string[]
  count: number
  seconds: number
}

function loadChoice(): Choice {
  try {
    const c = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Partial<Choice>
    return {
      scope: Array.isArray(c.scope) ? c.scope : [],
      count: COUNTS.includes(c.count ?? 0) ? c.count! : 10,
      seconds: TIMES.includes(c.seconds ?? -1) ? c.seconds! : 20,
    }
  } catch {
    return { scope: [], count: 10, seconds: 20 }
  }
}

export function bestKey(count: number, seconds: number): string {
  return `ct.best:${count}:${seconds}`
}

/** Start screen: the supervisor picks what to practise, then hands the screen to the operator. */
export function Practice() {
  const s = useStructure()
  const navigate = useNavigate()
  const [data, setData] = useState<QuizData | null>(null)
  const [waiting, setWaiting] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [choice, setChoice] = useState<Choice>(loadChoice)

  useEffect(() => {
    if (s.loading) return
    let alive = true
    loadAllForQuiz()
      .then(({ items, links }) => {
        if (!alive) return
        setData(prepareQuizData(s.types, s.fields, s.relations, items, links))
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
    return { all, scope, now: readiness(data, scope) }
  }, [data, choice.scope])

  useEffect(() => {
    localStorage.setItem(STORE, JSON.stringify(choice))
  }, [choice])

  if (error) return <ErrorBox>{error}</ErrorBox>
  if (!data || !ready) return <Loading label="Getting questions ready…" />

  const { all, scope, now } = ready
  const possible = now?.possible ?? 0
  const best = Number(localStorage.getItem(bestKey(choice.count, choice.seconds)) ?? 0)

  function toggle(id: string) {
    setChoice((c) => {
      const set = new Set(c.scope.filter((x) => all?.parents.some((p) => p.id === x)))
      if (set.has(id)) set.delete(id)
      else set.add(id)
      return { ...c, scope: [...set] }
    })
  }

  function start() {
    const params = new URLSearchParams({ n: String(choice.count), t: String(choice.seconds) })
    if (scope.length) params.set('p', scope.join(','))
    navigate(`/play?${params.toString()}`)
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <PageHeader
        title="Practice"
        sub="Choose what to practise, then hand the screen to the operator and press Start. Questions are made from verified records."
      />

      {!all ? (
        <ErrorBox>Practice needs a structure where one record type holds another (for example Program → Component).</ErrorBox>
      ) : (
        <section className="flex flex-col gap-5 rounded-3xl bg-panel p-4 sm:p-6">
          <div className="flex flex-col gap-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <div className="font-extrabold">{all.parentLabel}</div>
              <div className="text-sm text-mute">{scope.length ? `${scope.length} chosen` : 'All'}</div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Chip selected={scope.length === 0} onClick={() => setChoice((c) => ({ ...c, scope: [] }))}>
                All
              </Chip>
              {all.parents.map((p) => (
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
                {COUNTS.map((n) => (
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
                    {t === 0 ? 'Off' : `${t} s`}
                  </Chip>
                ))}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={start}
            disabled={possible === 0}
            className="flex h-16 w-full cursor-pointer items-center justify-center gap-3 rounded-2xl bg-coral text-xl font-extrabold transition hover:bg-coral-deep disabled:cursor-not-allowed disabled:opacity-50"
          >
            <IconPlay size={26} /> Start practice
          </button>

          <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-sm text-mute">
            <span>
              {now?.children ?? 0} {all.childLabel.toLowerCase()} on {scope.length ? 'these' : 'all'}{' '}
              {all.parentLabel.toLowerCase()} · {now?.childrenWithPhoto ?? 0} with photos
            </span>
            {best > 0 && <span>Best score on this device: {best.toLocaleString('en-US')}</span>}
          </div>
        </section>
      )}

      {all && possible === 0 && (
        <Notice>
          Not enough verified records to make questions yet. Practice needs at least one verified {all.parentLabel.toLowerCase()}{' '}
          with {all.childLabel.toLowerCase()} on it, and at least four verified {all.childLabel.toLowerCase()} in total.
        </Notice>
      )}
      {all && possible > 0 && possible < choice.count && (
        <Notice>
          Only {possible} different questions can be made from {scope.length ? 'these' : 'the'} {all.parentLabel.toLowerCase()} right now,
          so the round will be shorter. More {all.childLabel.toLowerCase()} and photos make more questions.
        </Notice>
      )}
      {waiting > 0 && (
        <p className="px-1 text-sm text-mute">
          {waiting} {waiting === 1 ? 'record is' : 'records are'} waiting for a check and {waiting === 1 ? 'is' : 'are'} not used
          in practice yet.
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
