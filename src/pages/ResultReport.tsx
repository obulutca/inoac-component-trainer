import { useCallback, useEffect, useState } from 'react'
import { Navigate, useLocation, useNavigate, useParams } from 'react-router'
import logoUrl from '../assets/inoac-logo.png'
import { IconBack, IconCheck, IconDownload, IconX } from '../components/icons'
import { Button, ErrorBox, Loading } from '../components/ui'
import { useAuth } from '../lib/auth'
import { errorText, loadItems } from '../lib/data'
import { cachedUrl, resolveUrl } from '../lib/photos'
import { codeOf } from '../lib/quiz'
import { loadAttempt, type AnswerRecord, type Attempt, type Operator } from '../lib/results'
import type { Item, Photo } from '../lib/types'

type Loaded = { attempt: Attempt; operator: Operator | null; answers: AnswerRecord[]; items: Map<string, Item> }

function pct(right: number, total: number): number {
  return total ? Math.round((right * 100) / total) : 0
}

function fullDate(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

function duration(a: Attempt): string | null {
  if (!a.started_at) return null
  const s = Math.round((Date.parse(a.finished_at) - Date.parse(a.started_at)) / 1000)
  if (!Number.isFinite(s) || s <= 0) return null
  const m = Math.floor(s / 60)
  return m ? `${m} min ${s % 60} s` : `${s} s`
}

/**
 * One saved result as a printable A4 page. It opens on screen first;
 * "Download PDF" uses the browser's own print window ("Save as PDF"), so no extra package is needed (K-17).
 */
export function ResultReport() {
  const { id = '' } = useParams()
  return <ResultPage key={id} id={id} />
}

function ResultPage({ id }: { id: string }) {
  const navigate = useNavigate()
  const fromReports = useLocation().state?.from === 'reports'
  const { isAdmin } = useAuth()
  const [data, setData] = useState<Loaded | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [settled, setSettled] = useState(new Set<number>())
  const finish = useCallback((i: number) => {
    setSettled((done) => (done.has(i) ? done : new Set(done).add(i)))
  }, [])
  // A stalled photo must not block printing for good.
  const [waited, setWaited] = useState(false)
  useEffect(() => {
    if (!data) return
    const id = window.setTimeout(() => setWaited(true), 15000)
    return () => window.clearTimeout(id)
  }, [data])
  const ready = data && (waited || settled.size === data.answers.length)

  useEffect(() => {
    if (!isAdmin) return
    let alive = true
    ;(async () => {
      try {
        const r = await loadAttempt(id)
        const ids = r.answers.flatMap((x) => [x.subject_id, x.correct_id, x.picked_id]).filter((v): v is string => !!v)
        const items = await loadItems(ids)
        if (alive) setData({ ...r, items: new Map(items.map((i) => [i.id, i])) })
      } catch (e) {
        if (alive) setError(errorText(e))
      }
    })()
    return () => {
      alive = false
    }
  }, [id, isAdmin])

  // The saved PDF takes its file name from the page title.
  useEffect(() => {
    if (!data) return
    const before = document.title
    const who = data.operator?.name ?? 'Operator'
    document.title = `Result - ${who} - ${data.attempt.finished_at.slice(0, 10)}`
    return () => {
      document.title = before
    }
  }, [data])

  if (!isAdmin) return <Navigate to="/" replace />

  return (
    <div className="min-h-dvh bg-ground print:bg-white">
      <div className="no-print sticky top-0 z-10 flex flex-wrap items-center gap-2 bg-deep px-4 py-3 shadow-lg">
        <Button variant="ghost" onClick={() => fromReports ? navigate(-1) : navigate('/reports')}>
          <IconBack size={20} /> Reports
        </Button>
        <div className="ml-auto flex items-center gap-3">
          <span className="hidden text-sm text-mute sm:inline">In the print window choose “Save as PDF”.</span>
          <Button variant="azure" disabled={!ready} onClick={() => window.print()}>
            <IconDownload size={18} /> {ready || error ? 'Download PDF' : 'Preparing…'}
          </Button>
        </div>
      </div>

      <div className="px-3 py-5 print:p-0">
        {error && (
          <div className="mx-auto max-w-[210mm]">
            <ErrorBox>{error}</ErrorBox>
          </div>
        )}
        {!data && !error && <Loading label="Opening the report…" />}
        {data && <Paper data={data} finish={finish} />}
      </div>
    </div>
  )
}

function Paper({ data, finish }: { data: Loaded; finish: (i: number) => void }) {
  const { attempt: a, operator, answers, items } = data
  const score = pct(a.correct, a.total)
  const wrong = answers.filter((x) => !x.is_right && x.picked_label !== null).length
  const blank = answers.filter((x) => x.picked_label === null).length
  const isExam = a.mode === 'exam'
  const verdict = a.passed === true ? 'PASSED' : a.passed === false ? 'FAILED' : 'PRACTICE'
  const verdictColour = a.passed === true ? 'bg-[#1d8a4e]' : a.passed === false ? 'bg-[#c0392b]' : 'bg-[#5b6478]'
  const time = duration(a)

  const facts: Array<[string, string]> = [
    ['Operator', operator?.name ?? 'Deleted operator'],
    ['Badge no.', operator?.badge ?? '—'],
    ['Date', fullDate(a.finished_at)],
    ['Programs', a.scope_label ?? 'All'],
    ['Run by', a.run_by_name ?? '—'],
    ['Time', [a.seconds ? `${a.seconds} s per question` : null, time ? `${time} in total` : null].filter(Boolean).join(' · ') || '—'],
  ]

  return (
    <article className="report-paper mx-auto flex max-w-[210mm] flex-col gap-5 rounded-lg bg-white p-4 text-[13px] sm:p-[10mm] leading-snug text-[#1b1f2a] shadow-2xl print:max-w-none print:rounded-none print:p-0 print:shadow-none">
      <header className="flex items-start justify-between gap-4 border-b-2 border-[#1b1f2a] pb-3">
        <img src={logoUrl} alt="INOAC Exterior Systems" className="h-11 w-auto" />
        <div className="text-right">
          <div className="text-[20px] font-extrabold">{isExam ? 'Exam result' : 'Practice result'}</div>
          <div className="text-[#5b6478]">Component Trainer</div>
        </div>
      </header>

      <section className="grid grid-cols-[1fr_auto] items-stretch gap-4 max-sm:grid-cols-1">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
          {facts.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-[#5b6478]">{k}</dt>
              <dd className="font-bold [overflow-wrap:anywhere]">{v}</dd>
            </div>
          ))}
        </dl>
        <div className="flex min-w-[48mm] flex-col items-center justify-center gap-1 rounded-lg border-2 border-[#d7dbe4] px-4 py-3 text-center">
          <div className="text-[34px] leading-none font-extrabold tabular-nums">{score}%</div>
          <div className="text-[#5b6478]">
            {a.correct} of {a.total} right
          </div>
          {a.pass_mark !== null && <div className="text-[#5b6478]">Pass mark {a.pass_mark}%</div>}
          <div className={`mt-1 rounded-md px-3 py-1 text-[15px] font-extrabold tracking-wider text-white ${verdictColour}`}>{verdict}</div>
        </div>
      </section>

      <section className="flex flex-wrap gap-x-6 gap-y-1 rounded-lg bg-[#f2f4f8] px-4 py-2">
        <span>
          Right: <b>{a.correct}</b>
        </span>
        <span>
          Wrong: <b>{wrong}</b>
        </span>
        <span>
          No answer: <b>{blank}</b>
        </span>
      </section>

      <section>
        <h2 className="mb-2 text-[15px] font-extrabold">Answers</h2>
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b-2 border-[#1b1f2a] text-left text-[11px] tracking-wide text-[#5b6478] uppercase">
              <th className="w-7 py-1 pr-2">#</th>
              <th className="w-[16mm] py-1 pr-2">Part</th>
              <th className="py-1 pr-2">Question</th>
              <th className="py-1 pr-2">Answered</th>
              <th className="py-1 pr-2">Right answer</th>
              <th className="w-8 py-1"></th>
            </tr>
          </thead>
          <tbody>
            {answers.map((x, i) => {
              const shown = items.get(x.subject_id ?? '') ?? items.get(x.correct_id ?? '')
              return (
                <tr key={x.seq} className={`report-row border-b border-[#d7dbe4] align-top ${x.is_right ? '' : 'bg-[#fdf1f0]'}`}>
                  <td className="py-1.5 pr-2 tabular-nums text-[#5b6478]">{i + 1}</td>
                  <td className="py-1.5 pr-2">
                    <Pic photo={shown?.photos[0]} title={shown ? codeOf(shown) : ''} index={i} finish={finish} />
                  </td>
                  <td className="py-1.5 pr-2 font-bold [overflow-wrap:anywhere]">{x.question}</td>
                  <td className="py-1.5 pr-2 [overflow-wrap:anywhere]">{x.picked_label ?? <i className="text-[#5b6478]">No answer</i>}</td>
                  <td className="py-1.5 pr-2 [overflow-wrap:anywhere]">{x.is_right ? '' : (x.correct_label ?? '—')}</td>
                  <td className="py-1.5">
                    <span
                      className={`flex h-6 w-6 items-center justify-center rounded-full text-white ${x.is_right ? 'bg-[#1d8a4e]' : 'bg-[#c0392b]'}`}
                      aria-label={x.is_right ? 'Right' : 'Wrong'}
                    >
                      {x.is_right ? <IconCheck size={14} /> : <IconX size={14} />}
                    </span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </section>

      <section className="report-row mt-4 grid grid-cols-2 gap-10">
        {['Operator', 'Trainer'].map((who) => (
          <div key={who}>
            <div className="h-14 border-b border-[#1b1f2a]" />
            <div className="mt-1 flex justify-between text-[#5b6478]">
              <span>{who} signature</span>
              <span>Date</span>
            </div>
          </div>
        ))}
      </section>

      <style>{`@page { @bottom-right { content: "ID ${a.id.replace(/[^a-zA-Z0-9-]/g, '')}"; font: 9px sans-serif; } }`}</style>
      <footer className="flex justify-between border-t border-[#d7dbe4] pt-2 text-[11px] text-[#5b6478]">
        <span>INOAC Exterior Systems · Component Trainer</span>
        <span>
          Printed {shortDate(new Date().toISOString())} · ID {a.id.slice(0, 8)}
        </span>
      </footer>
    </article>
  )
}

/** A small part photo. Loaded at once (not lazily), so it is there when the page is printed. */
function Pic({ photo, title, index, finish }: { photo?: Photo; title: string; index: number; finish: (i: number) => void }) {
  const path = photo ? (photo.thumb_path ?? photo.path) : null
  const [url, setUrl] = useState<string | null>(path ? cachedUrl(path) : null)
  useEffect(() => {
    if (!path) return finish(index)
    if (url) return
    let alive = true
    resolveUrl(path).then((u) => {
      if (!alive) return
      if (u) setUrl(u)
      else finish(index)
    }).catch(() => { if (alive) finish(index) })
    return () => {
      alive = false
    }
  }, [path, url, index, finish])
  return (
    <div className="flex h-[14mm] w-[14mm] items-center justify-center overflow-hidden rounded border border-[#d7dbe4] bg-white" title={title}>
      {url && <img src={url} alt={title} onLoad={() => finish(index)} onError={() => finish(index)} className="h-full w-full object-contain" />}
    </div>
  )
}
