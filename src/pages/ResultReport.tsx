import { useCallback, useEffect, useState } from 'react'
import { Navigate, useLocation, useNavigate, useParams } from 'react-router'
import logoUrl from '../assets/inoac-logo.png'
import { IconBack, IconCheck, IconDownload, IconX } from '../components/icons'
import { SignaturePad } from '../components/SignaturePad'
import { Button, Confirm, ErrorBox, Loading } from '../components/ui'
import { useAuth } from '../lib/auth'
import { errorText, loadItems } from '../lib/data'
import { cachedUrl, resolveUrl } from '../lib/photos'
import { codeOf } from '../lib/quiz'
import { loadAttempt, loadSignatures, removeSignature, saveSignature, type AttemptSignature, type SignatureRole } from '../lib/results'
import { deliverFile } from '../lib/deliver'
import { makeReportPdf, reportDetails, shortDate, type ReportData as Loaded } from '../lib/reportPdf'
import type { Photo } from '../lib/types'

export function ResultReport() {
  const { id = '' } = useParams()
  return <ResultPage key={id} id={id} />
}

function ResultPage({ id }: { id: string }) {
  const navigate = useNavigate()
  const fromReports = useLocation().state?.from === 'reports'
  const { isAdmin, profile, session } = useAuth()
  const [signing, setSigning] = useState<SignatureRole | null>(null)
  const [removing, setRemoving] = useState<AttemptSignature | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [removeError, setRemoveError] = useState(false)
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
  }, [data?.attempt])
  const ready = data && (waited || settled.size === data.answers.length)

  useEffect(() => {
    if (!isAdmin) return
    let alive = true
    ;(async () => {
      try {
        const [r, signatures] = await Promise.all([loadAttempt(id), loadSignatures(id)])
        const ids = r.answers.flatMap((x) => [x.subject_id, x.correct_id, x.picked_id]).filter((v): v is string => !!v)
        const items = await loadItems(ids)
        if (alive) setData({ ...r, signatures, items: new Map(items.map((i) => [i.id, i])) })
      } catch (e) {
        if (alive) setError(errorText(e))
      }
    })()
    return () => {
      alive = false
    }
  }, [id, isAdmin])

  const [making, setMaking] = useState(false)
  const [readyFile, setReadyFile] = useState<File | null>(null)
  const [pdfError, setPdfError] = useState(false)
  const trainer = profile?.display_name?.trim() || (profile?.email || session?.user.email)?.split('@')[0]?.trim()
  const signer = signing === 'operator' ? data?.operator?.name.trim() : trainer

  function changeSignatures(signatures: AttemptSignature[]) {
    setReadyFile(null)
    setPdfError(false)
    setData((current) => current && { ...current, signatures })
  }

  async function remove() {
    if (!data || !removing || deleting) return
    setDeleting(true)
    try {
      await removeSignature(removing)
      changeSignatures(data.signatures.filter((s) => s.role !== removing.role))
      setRemoving(null)
    } catch {
      setRemoveError(true)
    } finally {
      setDeleting(false)
    }
  }

  async function download() {
    if (!data || making || signing || removing) return
    setMaking(true)
    setPdfError(false)
    try {
      // On a retry the right side is skipped, preserving iOS user activation.
      const file = readyFile ?? await makeReportPdf(data)
      const delivered = await deliverFile(file)
      setReadyFile(delivered ? null : file)
    } catch {
      setPdfError(true)
    } finally {
      setMaking(false)
    }
  }

  // Keep the print dialog's suggested file name.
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
          <div className="hidden sm:block">
            <Button variant="ghost" className="text-sm" disabled={!ready} onClick={() => window.print()}>
              {ready || error ? 'Print' : 'Preparing…'}
            </Button>
          </div>
          <Button variant="azure" disabled={!data || making || !!signing || !!removing} onClick={() => void download()}>
            <IconDownload size={18} /> {making ? (readyFile ? 'Saving…' : 'Making PDF…') : readyFile ? 'Save PDF' : 'Download PDF'}
          </Button>
        </div>
      </div>

      <div className="px-3 py-5 print:p-0">
        {pdfError && <div className="no-print mx-auto mb-3 max-w-[210mm]"><ErrorBox>Could not make the PDF. Try again.</ErrorBox></div>}
        {error && (
          <div className="mx-auto max-w-[210mm]">
            <ErrorBox>{error}</ErrorBox>
          </div>
        )}
        {!data && !error && <Loading label="Opening the report…" />}
        {data && <Paper data={data} finish={finish} busy={making || !!signing || !!removing}
          onSign={setSigning} onRemove={(s) => { setRemoveError(false); setRemoving(s) }} />}
      </div>
      {data && signing && (
        <div className="no-print">
          {signer && Array.from(signer).length <= 120 ? (
            <SignaturePad title={signing === 'operator' ? 'Operator signature' : 'Trainer signature'}
              name={signer} onClose={() => setSigning(null)}
              onSave={async (image) => {
                const saved = await saveSignature(id, signing, signer, image)
                changeSignatures([...data.signatures, saved])
                setSigning(null)
              }} />
          ) : (
            <Confirm title="Check the name" body="The signer needs a name between 1 and 120 characters."
              confirmLabel="OK" onClose={() => setSigning(null)} onConfirm={() => setSigning(null)} />
          )}
        </div>
      )}
      {removing && (
        <div className="no-print">
          <Confirm title="Remove this signature?" confirmLabel="Remove" busy={deleting}
            body={removeError ? <ErrorBox>Could not remove the signature. Reopen the report and try again.</ErrorBox>
              : <>{removing.signer_name} · {shortDate(removing.signed_at)}</>}
            onClose={() => { if (!deleting) setRemoving(null) }} onConfirm={() => void remove()} />
        </div>
      )}
    </div>
  )
}

function Paper({ data, finish, busy, onSign, onRemove }: {
  data: Loaded
  finish: (i: number) => void
  busy: boolean
  onSign: (role: SignatureRole) => void
  onRemove: (signature: AttemptSignature) => void
}) {
  const { attempt: a, answers, items } = data
  const { title, score, wrong, blank, verdict, verdictColour, facts } = reportDetails(data)

  return (
    <article className="report-paper mx-auto flex max-w-[210mm] flex-col gap-5 rounded-lg bg-white p-4 text-[13px] sm:p-[10mm] leading-snug text-[#1b1f2a] shadow-2xl print:max-w-none print:rounded-none print:p-0 print:shadow-none">
      <header className="flex items-start justify-between gap-4 border-b-2 border-[#1b1f2a] pb-3">
        <img src={logoUrl} alt="INOAC Exterior Systems" className="h-11 w-auto" />
        <div className="text-right">
          <div className="text-[20px] font-extrabold">{title}</div>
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

      <section className="report-row mt-4 grid gap-6 sm:grid-cols-2 sm:gap-10 print:grid-cols-2 print:gap-10">
        {(['operator', 'trainer'] as const).map((role) => {
          const signed = data.signatures.find((s) => s.role === role)
          const title = role === 'operator' ? 'Operator signature' : 'Trainer signature'
          return (
            <div key={role} className="min-w-0">
              <div className="flex h-20 items-end justify-center border-b border-[#1b1f2a] print:h-14">
                {signed ? (
                  <img src={signed.image} alt={title} className="h-full w-full object-contain py-1" />
                ) : (
                  <Button className="no-print mb-2 min-h-14 w-full" variant="azure" disabled={busy}
                    aria-label={title + ': Tap to sign'} onClick={() => onSign(role)}>Tap to sign</Button>
                )}
              </div>
              <div className="mt-1 flex justify-between gap-1 text-[#5b6478]">
                <span>{title}</span>
                <span>{signed ? shortDate(signed.signed_at) : 'Date'}</span>
              </div>
              {signed && (
                <>
                  <div className="font-bold [overflow-wrap:anywhere]">{signed.signer_name}</div>
                  <Button className="no-print mt-1 text-sm text-white" disabled={busy}
                    onClick={() => onRemove(signed)}>Remove</Button>
                </>
              )}
            </div>
          )
        })}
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
