import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router'
import { IconCheck, IconX } from '../components/icons'
import { Logo } from '../components/Logo'
import { Thumb } from '../components/Thumb'
import { Button, Confirm, ErrorBox } from '../components/ui'
import { errorText, loadAllForQuiz } from '../lib/data'
import { resolveUrl } from '../lib/photos'
import { answerRecord, buildRound, codeOf, prepareQuizData, type Option, type Question, type QuizData } from '../lib/quiz'
import { operatorLabel, passMarkOf, saveAttempt, type OperatorInput, type SavedAttempt } from '../lib/results'
import { useStructure } from '../lib/structure'
import type { PlayState } from './Practice'

interface Result {
  picked: string | null
  right: boolean
}

interface Answered extends Result {
  q: Question
  ms: number
}

type SaveState = { status: 'off' } | { status: 'saving' } | { status: 'saved'; saved: SavedAttempt } | { status: 'failed'; message: string }

/** Answer tiles in design B colours, by position. */
const TILES = [
  { bg: 'bg-coral', text: 'text-white', num: 'text-coral' },
  { bg: 'bg-azure', text: 'text-white', num: 'text-azure' },
  { bg: 'bg-sun', text: 'text-[#241a00]', num: 'text-[#9a6c00]' },
  { bg: 'bg-jade', text: 'text-white', num: 'text-jade' },
]

function readParams(sp: URLSearchParams) {
  const n = Math.min(50, Math.max(1, Number(sp.get('n')) || 10))
  const t = Math.min(120, Math.max(0, Number(sp.get('t')) || 0))
  const scope = (sp.get('p') ?? '').split(',').filter(Boolean)
  const exam = sp.get('m') === 'exam'
  return { n, t, scope, exam }
}

/** Warm the photo cache for the next question so it appears at once. */
function preload(q: Question | undefined) {
  if (!q) return
  const paths: string[] = []
  if (q.hideParentLabel && q.parent?.photos[0]) paths.push(q.parent.photos[0].path)
  if (q.subject?.photos[0]) paths.push(q.subject.photos[0].path)
  for (const o of q.options) {
    const p = o.item?.photos[0]
    if (p) paths.push(p.thumb_path ?? p.path)
  }
  for (const path of paths) {
    void resolveUrl(path).then((url) => {
      if (url) new Image().src = url
    })
  }
}

/**
 * Full-screen round: one question at a time, optional timer, results. No points: it is for learning.
 * Practice shows right or wrong after each answer. An exam does not: it moves on and shows everything at
 * the end, then saves the result for the operator.
 */
export function Play() {
  const s = useStructure()
  const navigate = useNavigate()
  const location = useLocation()
  const [sp] = useSearchParams()
  const { n, t, scope, exam } = useMemo(() => readParams(sp), [sp])
  const operator = (location.state as PlayState | null)?.operator
  const home = exam ? '/exam' : '/practice'

  const [data, setData] = useState<QuizData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [round, setRound] = useState<Question[] | null>(null)
  const [index, setIndex] = useState(0)
  const [result, setResult] = useState<Result | null>(null)
  const [answers, setAnswers] = useState<Answered[]>([])
  const [streak, setStreak] = useState(0)
  const [bestStreak, setBestStreak] = useState(0)
  const [finished, setFinished] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [left, setLeft] = useState(t * 1000)
  const [save, setSave] = useState<SaveState>({ status: 'off' })
  const questionBox = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState<Question | null>(null)
  const shownAt = useRef(0)
  const elapsed = useRef(0)
  const advanceLeft = useRef(450)
  const startedAt = useRef(new Date().toISOString())

  useEffect(() => {
    if (s.loading) return
    let alive = true
    loadAllForQuiz()
      .then(({ items, links, similar }) => alive && setData(prepareQuizData(s.types, s.fields, s.relations, items, links, similar)))
      .catch((e) => alive && setError(errorText(e)))
    return () => {
      alive = false
    }
  }, [s.loading, s.types, s.fields, s.relations])

  const startRound = useCallback((missed?: Question[]) => {
    if (!data) return
    setReady(null)
    setRound(missed ?? buildRound(data, { count: n, scope }))
    setIndex(0)
    setResult(null)
    setAnswers([])
    setStreak(0)
    setBestStreak(0)
    setFinished(false)
    setSave({ status: 'off' })
    startedAt.current = new Date().toISOString()
    window.scrollTo(0, 0)
  }, [data, n, scope])

  useEffect(() => {
    startRound()
  }, [startRound])

  const q = round?.[index]

  // Include a photo-only parent in the timer gate.
  const settled = useMemo(() => {
    const pending = new Set(['transition'])
    if (q?.hideParentLabel && q.parent?.photos[0]) pending.add(q.parent.photos[0].path)
    if (q?.subject?.photos[0]) pending.add(q.subject.photos[0].path)
    if (q?.layout === 'photos') {
      for (const option of q.options) {
        const photo = option.item?.photos[0]
        if (photo) pending.add(photo.thumb_path ?? photo.path)
      }
    }
    return (path: string) => {
      if (q && pending.delete(path) && !pending.size) setReady(q)
    }
  }, [q])

  useLayoutEffect(() => {
    if (!round || !q) return
    elapsed.current = 0
    advanceLeft.current = 450
    setLeft(t * 1000)
    preload(round[index + 1])
    let active = true
    const animations = questionBox.current?.getAnimations?.() ?? []
    void Promise.allSettled(animations.map((a) => a.finished)).then(() => {
      if (active) settled('transition')
    })
    // A stalled image or signing request must not block the round forever.
    const fallback = window.setTimeout(() => setReady(q), 8000)
    return () => {
      active = false
      window.clearTimeout(fallback)
    }
  }, [round, q, index, t, settled])

  const running = !!q && ready === q && !leaving && !finished && !result
  useLayoutEffect(() => {
    if (!running) return
    shownAt.current = performance.now() - elapsed.current
    return () => {
      elapsed.current = performance.now() - shownAt.current
    }
  }, [running])

  const answer = useCallback(
    (key: string | null) => {
      if (!q || !running) return
      const right = key === q.correct
      const r = { picked: key, right }
      setResult(r)
      setAnswers((a) => [...a, { ...r, q, ms: performance.now() - shownAt.current }])
      setStreak((v) => (right ? v + 1 : 0))
      if (right) setBestStreak((b) => Math.max(b, streak + 1))
      // In an exam the phone must not give the answer away.
      if (!right && !exam) navigator.vibrate?.([60, 40, 60])
    },
    [q, running, streak, exam],
  )

  /** Saves the finished round for the operator (exams always; practice only when an operator was named). */
  const store = useCallback(
    async (list: Answered[], who: OperatorInput) => {
      if (!data || !list.length) return
      setSave({ status: 'saving' })
      try {
        const scopeLabel = scope.length
          ? scope
              .map((id) => data.items.get(id))
              .filter((i) => !!i)
              .map((i) => codeOf(i!))
              .join(', ')
          : 'All'
        const saved = await saveAttempt({
          mode: exam ? 'exam' : 'practice',
          operator: who,
          scope,
          scopeLabel,
          seconds: t,
          startedAt: startedAt.current,
          answers: list.map((a, i) => ({ seq: i + 1, ...answerRecord(a.q, a.picked), ms: Math.round(a.ms) })),
        })
        setSave({ status: 'saved', saved })
      } catch (e) {
        setSave({ status: 'failed', message: errorText(e) })
      }
    },
    [data, scope, exam, t],
  )

  // Timer: when it runs out the question counts as missed.
  useLayoutEffect(() => {
    if (!running || t === 0) return
    const id = window.setInterval(() => {
      const ms = Math.max(0, t * 1000 - (performance.now() - shownAt.current))
      setLeft(ms)
      if (ms === 0) answer(null)
    }, 100)
    return () => window.clearInterval(id)
  }, [running, t, answer])

  const next = useCallback(() => {
    if (!round) return
    if (index + 1 >= round.length) {
      setFinished(true)
      if (operator) void store(answers, operator)
      window.scrollTo(0, 0)
      return
    }
    setIndex((i) => i + 1)
    setResult(null)
    window.scrollTo(0, 0)
  }, [round, index, operator, store, answers])

  // Exam: no feedback, so move on by itself a moment after the answer.
  useLayoutEffect(() => {
    if (!exam || !result || leaving || finished) return
    const start = performance.now()
    const id = window.setTimeout(next, advanceLeft.current)
    return () => {
      window.clearTimeout(id)
      advanceLeft.current = Math.max(0, advanceLeft.current - (performance.now() - start))
    }
  }, [exam, result, leaving, finished, next])

  // Keyboard on PC: 1-4 (or T / F) to answer, Enter or Space for the next question.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!q || finished || leaving || e.metaKey || e.ctrlKey || e.altKey) return
      if (!result) {
        const i = Number(e.key) - 1
        if (q.layout !== 'numbers' && i >= 0 && i < q.options.length) answer(q.options[i].key)
        if (q.layout === 'truefalse' && (e.key === 't' || e.key === 'f')) answer(e.key === 't' ? 'true' : 'false')
      } else if (!exam && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault()
        next()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [q, result, finished, leaving, answer, next, exam])

  function close() {
    if (answers.length > 0 && !finished) setLeaving(true)
    else navigate(home)
  }

  // An exam needs to know who is taking it; reloading the page loses that.
  if (exam && !operator) return <Navigate to="/exam" replace />

  if (error)
    return (
      <Shell>
        <ErrorBox>{error}</ErrorBox>
        <Button onClick={() => navigate(home)}>Back</Button>
      </Shell>
    )

  if (!round)
    return (
      <Shell>
        <div className="flex flex-col items-center gap-4 py-24 text-center">
          <div className="animate-pulse">
            <Logo height={36} />
          </div>
          <div className="text-mute">Getting questions ready…</div>
        </div>
      </Shell>
    )

  if (round.length === 0)
    return (
      <Shell>
        <div className="flex flex-col items-center gap-4 py-16 text-center">
          <h1 className="text-[28px] font-extrabold">No questions yet</h1>
          <p className="text-mute">There are not enough verified records for these choices. Add parts, photos and checks first.</p>
          <Button variant="primary" onClick={() => navigate(home)}>
            Back
          </Button>
        </div>
      </Shell>
    )

  if (finished)
    return (
      <Results
        answers={answers}
        bestStreak={bestStreak}
        exam={exam}
        operator={operator}
        passMark={save.status === 'saved' && save.saved.pass_mark !== null ? save.saved.pass_mark : passMarkOf(s.settings)}
        save={save}
        onRetry={() => operator && void store(answers, operator)}
        onAgain={exam ? () => navigate('/exam') : () => startRound()}
        onMissed={exam ? undefined : () => startRound(answers.filter((a) => !a.right).map((a) => ({ ...a.q })))}
        onDone={() => navigate(home)}
      />
    )

  if (!q) return null
  const timed = t > 0
  const fraction = timed ? left / (t * 1000) : (index + (result ? 1 : 0)) / round.length

  return (
    <div className="min-h-[100dvh]">
      <div inert={leaving} className={`${leaving ? 'invisible' : ''} pt-safe mx-auto flex w-full max-w-3xl flex-col px-4 ${result && !exam ? 'pb-80' : 'pb-10'}`}>
        {/* Top bar */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={close}
            aria-label={exam ? 'Close exam' : 'Close practice'}
            className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-panel2 hover:bg-line"
          >
            <IconX size={18} />
          </button>
          <div className="text-[17px] font-bold" aria-live="polite">
            {exam && <span className="mr-2 rounded-full bg-sun px-2.5 py-0.5 text-sm font-extrabold text-[#241a00]">EXAM</span>}
            {index + 1} of {round.length}
          </div>
          <div className="h-11 w-11 shrink-0" aria-hidden="true" />
        </div>

        {/* Timer or progress */}
        <div className="mt-3 flex items-center gap-2.5">
          <div className="h-3 flex-1 overflow-hidden rounded-full bg-panel2">
            <div
              className={`h-full rounded-full transition-[width] duration-100 ease-linear ${timed && fraction < 0.3 ? 'bg-coral' : 'bg-sun'}`}
              style={{ width: `${Math.max(0, Math.min(1, fraction)) * 100}%` }}
            />
          </div>
          {timed && <div className="w-10 text-right text-[15px] font-bold tabular-nums">{Math.ceil(left / 1000)} s</div>}
        </div>

        {/* Program and streak */}
        <div className={`flex items-center gap-2 ${q.parent || (!exam && streak >= 2) ? 'mt-4 min-h-9' : ''}`}>
          {q.parent && (q.hideParentLabel ? (
            <Thumb key={q.parent.id} photo={q.parent.photos[0]} large onSettled={settled} className="h-24 w-36" />
          ) : (
            <span className="flex h-9 items-center rounded-full bg-white px-3.5 text-lg font-extrabold text-ground">
              {codeOf(q.parent)}
            </span>
          ))}
          {!exam && streak >= 2 && (
            <span className="ml-auto flex shrink-0 items-center gap-1 text-[15px] font-bold text-sun-soft">
              <Flame /> Streak ×{streak}
            </span>
          )}
        </div>

        {/* Question */}
        <div ref={questionBox} key={q.id} className="ct-in">
          {q.statement ? (
            <>
              <div className="mt-4 text-sm font-extrabold tracking-wide text-sun-soft uppercase">{q.title}</div>
              <h1 className="mt-1 mb-4 text-[26px] leading-tight font-extrabold [overflow-wrap:anywhere] sm:text-[30px]">
                {q.statement}
              </h1>
            </>
          ) : (
            <h1 className="mt-4 mb-4 text-[26px] leading-tight font-extrabold [overflow-wrap:anywhere] sm:text-[30px]">{q.title}</h1>
          )}

          {q.subject && (
            <div className="mb-4 overflow-hidden rounded-3xl bg-white">
              <Thumb
                photo={q.subject.photos[0]}
                onSettled={settled}
                large
                className={`w-full rounded-none ${q.layout === 'photos' ? 'h-[22vh] max-h-52 min-h-32' : 'h-[30vh] max-h-72 min-h-40'}`}
              />
              {!q.hideSubjectLabel && (
                <div className="flex items-baseline gap-2 px-4 pb-3 text-ground">
                  <span className="text-lg font-extrabold [overflow-wrap:anywhere]">{codeOf(q.subject)}</span>
                  {q.subject.code && q.subject.name && q.subject.code !== q.subject.name && (
                    <span className="truncate text-[15px] text-[#4a5280]">{q.subject.code}</span>
                  )}
                </div>
              )}
            </div>
          )}

          <fieldset disabled={!running} className="min-w-0">
            <Answers q={q} result={result} hideTruth={exam} onPick={answer} onSettled={settled} />
          </fieldset>

          {!result && (
            <p className="mt-5 text-center font-medium text-[#dfe4ff]">
              {!running ? 'Getting ready…' : timed ? 'Tap an answer before the bar runs out.' : 'Tap an answer.'}
            </p>
          )}
        </div>
      </div>

      {result && !exam && !leaving && <Feedback q={q} result={result} last={index + 1 >= round.length} onNext={next} />}

      {leaving && (
        <Confirm
          title={exam ? 'End this exam?' : 'End this round?'}
          body={exam ? 'Nothing is saved. You go back to the exam start.' : 'You will go back to the practice start.'}
          confirmLabel={exam ? 'End exam' : 'End round'}
          onConfirm={() => navigate(home)}
          onClose={() => setLeaving(false)}
        />
      )}
    </div>
  )
}

function Shell({ children }: { children: ReactNode }) {
  return <div className="pt-safe-page mx-auto flex min-h-[100dvh] max-w-xl flex-col gap-4 px-4 pb-8">{children}</div>
}

function Answers({
  q,
  result,
  hideTruth,
  onSettled,
  onPick,
}: {
  q: Question
  result: Result | null
  hideTruth: boolean
  onSettled: (path: string) => void
  onPick: (key: string) => void
}) {
  return (
    <div
      className={`grid gap-3 ${q.layout === 'text' ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-2'} ${
        q.options.length === 3 && q.layout !== 'text' ? 'sm:grid-cols-3' : ''
      }`}
      role="group"
      aria-label="Answers"
    >
      {q.options.map((o, i) => (
        <AnswerTile key={o.key} q={q} o={o} i={i} result={result} hideTruth={hideTruth} onPick={onPick} onSettled={onSettled} />
      ))}
    </div>
  )
}

function AnswerTile({
  q,
  o,
  i,
  result,
  hideTruth,
  onSettled,
  onPick,
}: {
  q: Question
  o: Option
  i: number
  result: Result | null
  hideTruth: boolean
  onSettled: (path: string) => void
  onPick: (key: string) => void
}) {
  const isRight = o.key === q.correct
  const isPicked = result?.picked === o.key
  const tf = q.layout === 'truefalse'
  const tile = tf ? { bg: 'bg-panel2', text: 'text-white', num: '' } : TILES[i % 4]

  let state = 'border-transparent hover:brightness-110 active:scale-[.98]'
  if (result && hideTruth) {
    // Exam: only show which one was tapped, never whether it was right.
    state = isPicked ? 'border-white scale-[.98]' : 'border-transparent opacity-35'
  } else if (result) {
    if (isRight) state = 'border-white ct-pop'
    else if (isPicked) state = 'border-white ct-shake'
    else state = 'border-transparent opacity-35'
  }

  const badge =
    result && !hideTruth && (isRight || isPicked) ? (
      <span
        className={`absolute -top-2 -right-2 z-10 flex h-8 w-8 items-center justify-center rounded-full border-2 border-white ${
          isRight ? 'bg-jade' : 'bg-[#b8322b]'
        }`}
      >
        {isRight ? <IconCheck size={16} /> : <IconX size={16} />}
      </span>
    ) : null

  const common = `relative flex cursor-pointer rounded-2xl border-4 text-left transition ${tile.bg} ${tile.text} ${state} disabled:cursor-default`
  const label = o.photoOnly ? `Photo ${i + 1}` : `${i + 1}. ${o.label}${o.sub ? `, ${o.sub}` : ''}`

  if (q.layout === 'photos')
    return (
      <button type="button" disabled={!!result} onClick={() => onPick(o.key)} aria-label={label} className={`${common} flex-col gap-1.5 p-2`}>
        {badge}
        <div className="relative">
          <Thumb photo={o.item?.photos[0]} onSettled={onSettled} className={`w-full sm:h-36 ${o.photoOnly ? 'h-32' : 'h-24'}`} />
          <span className={`absolute top-1 left-2 text-[15px] font-extrabold ${tile.num}`}>{i + 1}</span>
        </div>
        {!o.photoOnly && (
          <>
            <span className="px-1 text-lg leading-tight font-extrabold [overflow-wrap:anywhere] sm:text-xl">{o.label}</span>
            {o.sub && <span className="-mt-1 truncate px-1 text-sm font-medium opacity-90">{o.sub}</span>}
          </>
        )}
      </button>
    )

  if (q.layout === 'numbers')
    return (
      <button type="button" disabled={!!result} onClick={() => onPick(o.key)} aria-label={label} className={`${common} h-24 items-center justify-center`}>
        {badge}
        <span className="text-[44px] leading-none font-extrabold tabular-nums">{o.label}</span>
      </button>
    )

  if (tf)
    return (
      <button type="button" disabled={!!result} onClick={() => onPick(o.key)} aria-label={o.label} className={`${common} h-28 flex-col items-center justify-center gap-1`}>
        {badge}
        <span className="text-2xl font-extrabold">{o.label}</span>
      </button>
    )

  return (
    <button type="button" disabled={!!result} onClick={() => onPick(o.key)} aria-label={label} className={`${common} min-h-16 items-center gap-3 p-3 sm:min-h-24`}>
      {badge}
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-lg font-extrabold ${tile.num}`}>{i + 1}</span>
      <span className="flex min-w-0 flex-col">
        <span className="text-lg leading-tight font-extrabold [overflow-wrap:anywhere] sm:text-xl">{o.label}</span>
        {o.sub && <span className="text-sm font-medium opacity-90">{o.sub}</span>}
      </span>
    </button>
  )
}

function ReviewPhotos({ q, summary = false }: { q: Question; summary?: boolean }) {
  const correct = q.options.find((o) => o.key === q.correct)
  const subject = summary || (q.hideSubjectLabel && q.kind !== 'identify') ? q.subject : undefined
  const answer = correct?.photoOnly ? correct.item : undefined
  const parent = q.hideParentLabel ? q.parent : undefined
  const first = subject ?? answer ?? parent ?? (summary ? correct?.item : undefined)
  if (!first) return null
  const second = subject ? answer ?? parent : answer ? parent : undefined
  return (
    <div className={`flex shrink-0 gap-2 ${summary ? 'flex-col' : ''}`}>
      <Thumb photo={first.photos[0]} className="h-20 w-24" />
      {second && <Thumb photo={second.photos[0]} className="h-20 w-24" />}
    </div>
  )
}

function Feedback({ q, result, last, onNext }: { q: Question; result: Result; last: boolean; onNext: () => void }) {
  const picked = q.options.find((o) => o.key === result.picked)
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    button.current?.focus({ preventScroll: true })
  }, [])
  const heading = result.right ? 'Correct!' : result.picked === null ? "Time's up" : q.layout === 'truefalse' ? 'Incorrect' : 'Not this one'
  return (
    <div className="ct-rise fixed inset-x-0 bottom-0 z-40" role="status">
      <div className="mx-auto max-w-3xl sm:px-4 sm:pb-4">
        <div
          className={`relative flex flex-col gap-2.5 overflow-hidden rounded-t-3xl p-4 pb-[max(16px,env(safe-area-inset-bottom))] shadow-[0_-8px_30px_rgba(0,0,0,.35)] sm:rounded-3xl sm:pb-4 ${
            result.right ? 'bg-[#0b7a4c]' : 'bg-[#b8322b]'
          }`}
        >
          {result.right && <Confetti />}
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/20">
              {result.right ? <IconCheck size={22} /> : <IconX size={22} />}
            </span>
            <span className="text-[28px] leading-none font-extrabold">{heading}</span>
          </div>
          <div className="flex items-center gap-3">
            <ReviewPhotos q={q} />
            <p className="min-w-0 font-medium [overflow-wrap:anywhere]">
              {q.layout === 'truefalse' ? (
                <>
                  {picked && `You chose ${picked.label}. `}
                  {q.correct === 'true' ? 'True' : 'False'} is correct. {q.explain.replace(/^(Yes|No)\. /, '')}
                </>
              ) : (
                <>{!result.right && picked?.label && `${picked.label} is not right. `}{q.explain}</>
              )}
            </p>
          </div>
          {!result.right && result.picked && q.tips?.[result.picked] && (
            <p className="rounded-xl bg-black/20 px-3 py-2 font-bold">
              <span className="text-sun-soft">Careful: </span>
              {q.tips[result.picked]}
            </p>
          )}
          <button
            ref={button}
            type="button"
            onClick={onNext}
            className="h-13 cursor-pointer rounded-2xl bg-white text-lg font-extrabold text-ground hover:bg-[#e9edff]"
          >
            {last ? 'See results' : 'Next question'}
          </button>
        </div>
      </div>
    </div>
  )
}

function Results({
  answers,
  bestStreak,
  exam,
  operator,
  passMark,
  save,
  onRetry,
  onAgain,
  onMissed,
  onDone,
}: {
  answers: Answered[]
  bestStreak: number
  exam: boolean
  operator?: OperatorInput
  passMark: number
  save: SaveState
  onRetry: () => void
  onAgain: () => void
  onMissed?: () => void
  onDone: () => void
}) {
  const right = answers.filter((a) => a.right).length
  const total = answers.length
  const share = total ? right / total : 0
  const percent = Math.round(share * 100)
  const passed = right * 100 >= passMark * total
  const stars = share >= 0.9 ? 3 : share >= 0.7 ? 2 : share >= 0.4 ? 1 : 0
  const misses = answers.filter((a) => !a.right)
  const name = operator?.name.trim() ?? ''
  const badge = operator?.badge.trim() ?? ''
  const who = operator ? (name ? operatorLabel({ name, badge: badge || null }) : badge) : null

  return (
    <div className="pt-safe-page mx-auto flex min-h-[100dvh] max-w-xl flex-col gap-5 px-4 pb-8">
      <div className="relative flex flex-col items-center gap-2 overflow-hidden rounded-3xl bg-panel p-6 text-center">
        {(exam ? passed : stars >= 2) && <Confetti />}
        <div className="text-sm font-extrabold tracking-wide text-sun-soft uppercase">{exam ? 'Exam complete' : 'Round complete'}</div>
        {who && <div className="text-lg font-bold [overflow-wrap:anywhere]">{who}</div>}
        {exam ? (
          <div
            className={`ct-bump mt-1 rounded-full px-5 py-1.5 text-2xl font-extrabold ${passed ? 'bg-jade text-white' : 'bg-[#b8322b] text-white'}`}
          >
            {passed ? 'Passed' : 'Not passed'}
          </div>
        ) : (
          <div className="flex gap-1.5" aria-label={`${stars} of 3 stars`}>
            {[0, 1, 2].map((i) => (
              <Star key={i} size={40} dim={i >= stars} />
            ))}
          </div>
        )}
        <div className="ct-bump text-5xl font-extrabold tabular-nums">
          {right} of {total}
        </div>
        <div className="text-lg">
          {exam ? `correct · ${percent}% · pass mark ${passMark}%` : `correct${bestStreak >= 2 ? ` · best streak ${bestStreak}` : ''}`}
        </div>
        <SaveLine save={save} onRetry={onRetry} />
      </div>

      {misses.length > 0 ? (
        <section className="flex flex-col gap-3 rounded-3xl bg-panel p-4">
          <h2 className="text-xl font-extrabold">Look at these again</h2>
          {misses.map(({ q, picked }, i) => {
            const wrong = q.options.find((o) => o.key === picked)
            return (
              <div key={`${q.id}-${i}`} className="flex gap-3 rounded-2xl bg-deep p-3">
                <ReviewPhotos q={q} summary />
                <div className="min-w-0">
                  <div className="font-bold [overflow-wrap:anywhere]">{q.statement ?? q.title}</div>
                  <div className="text-sm text-mute">
                    {picked === null ? 'No answer in time. ' : wrong?.label ? `You said ${wrong.label}. ` : ''}
                    {q.explain}
                    {picked && q.tips?.[picked] ? ` Careful: ${q.tips[picked]}` : ''}
                  </div>
                </div>
              </div>
            )
          })}
        </section>
      ) : (
        <div className="rounded-3xl bg-jade p-4 text-center text-lg font-bold">
          {exam ? 'Every answer was right.' : 'Perfect round. Every answer was right.'}
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row">
        {onMissed && misses.length > 0 && (
          <Button variant="azure" className="min-h-14 flex-1 text-lg" disabled={save.status === 'saving'} onClick={onMissed}>
            Practice missed again
          </Button>
        )}
        <Button variant="primary" className="h-14 flex-1 text-lg" disabled={save.status === 'saving'} onClick={onAgain}>
          {exam ? 'Next exam' : 'Play again'}
        </Button>
        <Button className="h-14 flex-1 text-lg" disabled={save.status === 'saving'} onClick={onDone}>
          {exam ? 'Done' : 'Back to practice'}
        </Button>
      </div>
    </div>
  )
}

function SaveLine({ save, onRetry }: { save: SaveState; onRetry: () => void }) {
  if (save.status === 'off') return null
  if (save.status === 'saving') return <div className="mt-1 animate-pulse text-mute">Saving the result…</div>
  if (save.status === 'saved')
    return (
      <div className="mt-1 flex items-center gap-1.5 font-bold text-jade-bright">
        <IconCheck size={18} /> Result saved
      </div>
    )
  return (
    <div className="mt-2 flex w-full flex-col items-center gap-2 text-left">
      <ErrorBox>Not saved yet. {save.message}</ErrorBox>
      <Button variant="azure" onClick={onRetry}>
        Try again
      </Button>
    </div>
  )
}

function Star({ size = 18, dim = false }: { size?: number; dim?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
      <path d="M10 1.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L10 14.8l-5.2 2.8 1-5.8L1.5 7.7l5.9-.8z" fill={dim ? '#34459f' : '#f2a900'} />
    </svg>
  )
}

function Flame() {
  return (
    <svg width="14" height="18" viewBox="0 0 14 18" aria-hidden="true">
      <path d="M7 1C9 5 12 7 12 11a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3C6 7 5 4 7 1z" fill="#ffd166" />
    </svg>
  )
}

function Confetti() {
  const bits = [
    { x: '8%', c: '#f2a900', d: '0s', r: 25 },
    { x: '22%', c: '#ffffff', d: '.1s', r: -30 },
    { x: '38%', c: '#e8453c', d: '.05s', r: 50 },
    { x: '55%', c: '#7fb6ff', d: '.15s', r: -15 },
    { x: '70%', c: '#f2a900', d: '.08s', r: 35 },
    { x: '84%', c: '#ffffff', d: '.18s', r: -45 },
    { x: '93%', c: '#e8453c', d: '.03s', r: 10 },
  ]
  return (
    <div className="ct-confetti pointer-events-none absolute inset-x-0 top-0 h-24" aria-hidden="true">
      {bits.map((b, i) => (
        <span
          key={i}
          className="absolute top-1 block h-3.5 w-2 rounded-sm"
          style={{ left: b.x, background: b.c, animationDelay: b.d, transform: `rotate(${b.r}deg)` }}
        />
      ))}
    </div>
  )
}
