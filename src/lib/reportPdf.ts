import logoUrl from '../assets/inoac-logo.png'
import { resolveUrl } from './photos'
import type { AnswerRecord, Attempt, AttemptSignature, Operator } from './results'
import type { Item } from './types'

export type ReportData = {
  attempt: Attempt
  operator: Operator | null
  answers: AnswerRecord[]
  items: Map<string, Item>
  signatures: AttemptSignature[]
}

export function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

export function reportDetails({ attempt: a, operator, answers }: ReportData) {
  const date = new Date(a.finished_at).toLocaleString('en-GB', {
    day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
  })
  const seconds = a.started_at ? Math.round((Date.parse(a.finished_at) - Date.parse(a.started_at)) / 1000) : 0
  const duration = seconds >= 60 ? `${Math.floor(seconds / 60)} min ${seconds % 60} s` : `${seconds} s`
  const facts: [string, string][] = [
    ['Operator', operator?.name ?? 'Deleted operator'],
    ['Badge no.', operator?.badge ?? '—'],
    ['Date', date],
    ['Programs', a.scope_label ?? 'All'],
    ['Run by', a.run_by_name ?? '—'],
    ['Time', [a.seconds ? `${a.seconds} s per question` : null, seconds > 0 ? `${duration} in total` : null].filter(Boolean).join(' · ') || '—'],
  ]
  return {
    facts,
    title: a.mode === 'exam' ? 'Exam result' : 'Practice result',
    score: a.total ? Math.round((a.correct * 100) / a.total) : 0,
    wrong: answers.filter((x) => !x.is_right && x.picked_label !== null).length,
    blank: answers.filter((x) => x.picked_label === null).length,
    verdict: a.passed === true ? 'PASSED' : a.passed === false ? 'FAILED' : 'PRACTICE',
    verdictColour: a.passed === true ? '#1d8a4e' : a.passed === false ? '#c0392b' : '#5b6478',
  }
}

const W = 595.28
const H = 841.89
const width = 1654
const height = 2339
const ink = '#1b1f2a'
const muted = '#5b6478'
const border = '#d7dbe4'

// All offsets and stream lengths count bytes, including the original binary JPEGs.
function pdfFile(pages: Uint8Array<ArrayBuffer>[], name: string): File {
  const encoder = new TextEncoder()
  const chunks: Uint8Array<ArrayBuffer>[] = []
  const offsets = [0]
  let size = 0
  function write(value: string | Uint8Array<ArrayBuffer>) {
    const bytes = typeof value === 'string' ? encoder.encode(value) : value
    chunks.push(bytes)
    size += bytes.length
  }
  function object(body: string, stream?: Uint8Array<ArrayBuffer>) {
    const id = offsets.length
    offsets.push(size)
    write(`${id} 0 obj\n<< ${body}`)
    if (stream) {
      write(` /Length ${stream.length} >>\nstream\n`)
      write(stream)
      write('\nendstream')
    } else write(' >>')
    write('\nendobj\n')
  }

  write('%PDF-1.4\n%âãÏÓ\n')
  object('/Type /Catalog /Pages 2 0 R')
  const kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')
  object(`/Type /Pages /Count ${pages.length} /Kids [${kids}]`)
  for (const jpeg of pages) {
    const page = offsets.length
    object(`/Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im ${page + 1} 0 R >> >> /Contents ${page + 2} 0 R`)
    object(`/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, jpeg)
    object('', encoder.encode(`q ${W} 0 0 ${H} 0 0 cm /Im Do Q`))
  }
  const xref = size
  write(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`)
  for (const offset of offsets.slice(1)) write(`${String(offset).padStart(10, '0')} 00000 n \n`)
  write(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`)
  return new File(chunks, name, { type: 'application/pdf' })
}

// A late signing response or decode must never paint on a later page.
async function withImage(source: Promise<string | null>, paint: (img: HTMLImageElement) => void) {
  const controller = new AbortController()
  const img = new Image()
  let url: string | undefined
  const timer = window.setTimeout(() => controller.abort(), 5000)
  const { signal } = controller
  const timeout = new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(new Error('Timeout'))))
  try {
    const src = await Promise.race([source, timeout])
    if (!src) return
    const response = await fetch(src, { signal })
    if (!response.ok) return
    url = URL.createObjectURL(await response.blob())
    img.src = url
    await Promise.race([img.decode(), timeout])
    if (img.naturalWidth && img.naturalHeight) paint(img)
  } catch {
    // A missing picture leaves the white box empty.
  } finally {
    clearTimeout(timer)
    img.removeAttribute('src')
    if (url) URL.revokeObjectURL(url)
  }
}

function jpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob?.type === 'image/jpeg' ? resolve(blob) : reject(new Error('JPEG failed')), 'image/jpeg', 0.86)
  })
}

export async function makeReportPdf(data: ReportData): Promise<File> {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  try {
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) throw new Error('Canvas unavailable')
    ctx.scale(width / W, height / H)
    const pages = await renderPages(ctx, data)
    const name = (data.operator?.name ?? '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '').trim() || 'Operator'
    return pdfFile(pages, `Result - ${Array.from(name).slice(0, 100).join('')} - ${data.attempt.finished_at.slice(0, 10)}.pdf`)
  } finally {
    canvas.width = canvas.height = 0
  }
}

// False means keep the finished file for a fresh user gesture. Never await before share/open.
export async function deliverReport(file: File): Promise<boolean> {
  const standalone = matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  let canShare = false
  try {
    canShare = (standalone || matchMedia('(pointer: coarse)').matches) &&
      !!navigator.share && !!navigator.canShare?.({ files: [file] })
  } catch {
    // Some browsers expose the API but reject file sharing.
  }
  if (canShare) {
    try {
      await navigator.share({ files: [file], title: file.name.slice(0, -4) })
      return true
    } catch {
      return false
    }
  }
  const url = URL.createObjectURL(file)
  window.setTimeout(() => URL.revokeObjectURL(url), 60000)
  if (standalone) return !!window.open(url, '_blank')
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  document.body.append(link)
  link.click()
  link.remove()
  return true
}

// Lay out in A4 points first so every footer knows the final page count.
async function renderPages(ctx: CanvasRenderingContext2D, data: ReportData) {
  const { attempt: a, answers, items } = data
  const d = reportDetails(data)
  const left = 30
  const right = W - left
  const bottom = H - 52
  const font = (size: number, bold = false) => {
    ctx.font = `${bold ? 700 : 400} ${size}px system-ui, sans-serif`
  }
  function text(s: string, x: number, y: number, size = 10, bold = false, colour = ink, align: CanvasTextAlign = 'left') {
    font(size, bold)
    ctx.fillStyle = colour
    ctx.textAlign = align
    ctx.textBaseline = 'top'
    ctx.fillText(s, x, y)
  }
  function box(x: number, y: number, w: number, h: number, colour: string, radius = 0, outline = false) {
    ctx.beginPath()
    // roundRect is missing before iOS 16; square corners are fine there.
    if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, radius)
    else ctx.rect(x, y, w, h)
    ctx.fillStyle = colour
    ctx.fill()
    if (outline) {
      ctx.lineWidth = 0.8
      ctx.strokeStyle = border
      ctx.stroke()
    }
  }
  function wrap(value: string, max: number, bold: boolean, size = 10) {
    font(size, bold)
    const lines: string[] = []
    let line = ''
    for (const word of value.trim().split(/\s+/)) {
      const next = line ? line + ' ' + word : word
      if (ctx.measureText(next).width <= max) { line = next; continue }
      if (line) lines.push(line)
      line = ''
      for (const char of word) {
        if (ctx.measureText(line + char).width > max) { lines.push(line); line = '' }
        line += char
      }
    }
    return [...lines, line]
  }
  function image(img: HTMLImageElement, x: number, y: number, w: number, h: number) {
    const scale = Math.min(w / img.naturalWidth, h / img.naturalHeight)
    const iw = img.naturalWidth * scale
    const ih = img.naturalHeight * scale
    ctx.drawImage(img, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih)
  }
  function mark(ok: boolean, y: number) {
    const x = right - 13
    box(x - 8, y - 8, 16, 16, ok ? '#1d8a4e' : '#c0392b', 8)
    ctx.beginPath()
    if (ok) {
      ctx.moveTo(x - 4, y)
      ctx.lineTo(x - 1, y + 3)
      ctx.lineTo(x + 4, y - 3)
    } else {
      ctx.moveTo(x - 3, y - 3)
      ctx.lineTo(x + 3, y + 3)
      ctx.moveTo(x + 3, y - 3)
      ctx.lineTo(x - 3, y + 3)
    }
    ctx.strokeStyle = 'white'
    ctx.lineWidth = 1.6
    ctx.stroke()
  }

  type Page = { draw: (() => void)[]; photos: Map<string, number[]> }
  const pages: Page[] = []
  function newPage() {
    const page: Page = { draw: [], photos: new Map() }
    pages.push(page)
    return page
  }
  let page = newPage()
  page.draw.push(() => {
    text(d.title, right, 28, 17, true, ink, 'right')
    text('Component Trainer', right, 51, 10, false, muted, 'right')
    box(left, 74, right - left, 1.5, ink)
    box(425, 89, right - 425, 111, 'white', 6, true)
    text(d.score + '%', 495, 95, 27, true, ink, 'center')
    text(`${a.correct} of ${a.total} right`, 495, 131, 10, false, muted, 'center')
    if (a.pass_mark !== null) text(`Pass mark ${a.pass_mark}%`, 495, 146, 10, false, muted, 'center')
    box(451, 165, 88, 24, d.verdictColour, 4)
    text(d.verdict, 495, 169, 12, true, 'white', 'center')
  })
  let y = 90
  for (const [label, value] of d.facts) {
    wrap(value, 302, true).forEach((line, i) => {
      if (y + 16 > bottom) { page = newPage(); y = left }
      const top = y
      page.draw.push(() => {
        if (!i) text(label, left, top, 10, false, muted)
        text(line, 107, top, 10, true)
      })
      y += 14
    })
    y += 3
  }
  if (pages.length === 1) y = Math.max(y, 200)
  if (y + 46 > bottom) { page = newPage(); y = left }
  const bar = y + 12
  page.draw.push(() => {
    box(left, bar, right - left, 29, '#f2f4f8', 5)
    text(`Right: ${a.correct}`, 42, bar + 8, 10, true)
    text(`Wrong: ${d.wrong}`, 141, bar + 8, 10, true)
    text(`No answer: ${d.blank}`, 245, bar + 8, 10, true)
  })
  y = bar + 43

  const columns = [34, 60, 115, 301, 421]
  const headerHeight = 43
  function tableHeader(top: number) {
    page.draw.push(() => {
      text('Answers', left, top, 12, true)
      ;['#', 'PART', 'QUESTION', 'ANSWERED', 'RIGHT ANSWER'].forEach((label, i) =>
        text(label, columns[i], top + 24, 8.5, true, muted))
      box(left, top + 42, right - left, 1, ink)
    })
    y = top + headerHeight
  }
  if (!answers.length) tableHeader(y)
  answers.forEach((answer, index) => {
    const values = [answer.question, answer.picked_label ?? 'No answer', answer.is_right ? '' : answer.correct_label ?? '—']
    const widths = [175, 109, 111]
    let size = 10
    let cells, rowHeight
    // Even an exceptionally long answer must fit as one row on a fresh page.
    do {
      cells = values.map((s, c) => wrap(s, widths[c], c === 0, size))
      rowHeight = Math.max(52, Math.max(...cells.map((lines) => lines.length)) * size * 1.35 + 14)
      if (rowHeight <= bottom - left - headerHeight) break
      size *= 0.9
    } while (true)
    if (y + rowHeight + (index ? 0 : headerHeight) > bottom) {
      page = newPage()
      tableHeader(left)
    } else if (!index) tableHeader(y)
    const top = y
    const photo = (items.get(answer.subject_id ?? '') ?? items.get(answer.correct_id ?? ''))?.photos[0]
    const path = photo?.thumb_path ?? photo?.path
    if (path) {
      if (!page.photos.has(path)) page.photos.set(path, [])
      page.photos.get(path)!.push(top)
    }
    page.draw.push(() => {
      if (!answer.is_right) box(left, top, right - left, rowHeight, '#fdf1f0')
      box(left, top + rowHeight - 0.7, right - left, 0.7, border)
      text(String(index + 1), columns[0], top + 9, 10, false, muted)
      box(columns[1], top + 6, 40, 40, 'white', 3, true)
      cells.forEach((lines, c) => lines.forEach((line, j) =>
        text(line, columns[c + 2], top + 7 + j * size * 1.35, size, c === 0)))
      mark(answer.is_right, top + 17)
    })
    y += rowHeight
  })
  const signers = (['operator', 'trainer'] as const).map((role, i) => {
    const signed = data.signatures.find((s) => s.role === role)
    const name = signed ? wrap(signed.signer_name, 250, true, 9) : []
    return { signed, name, x: left + i * 285, label: i ? 'Trainer' : 'Operator' }
  })
  const blockHeight = 81 + Math.max(...signers.map((s) => s.name.length)) * 12
  if (y + blockHeight > bottom) { page = newPage(); y = left }
  const signature = y + 58
  page.draw.push(() => {
    for (const { x, label, name, signed } of signers) {
      box(x, signature, 250, 0.8, ink)
      text(label + ' signature', x, signature + 5, 9, false, muted)
      text(signed ? shortDate(signed.signed_at) : 'Date', x + 250, signature + 5, 9, false, muted, 'right')
      name.forEach((line, n) => text(line, x, signature + 18 + n * 12, 9, true))
    }
  })

  const result: Uint8Array<ArrayBuffer>[] = []
  const printed = shortDate(new Date().toISOString())
  for (const [i, current] of pages.entries()) {
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, W, H)
    for (const draw of current.draw) draw()
    if (current === page) {
      // A saved signature must not silently disappear from a downloaded report.
      for (const { signed, x } of signers) {
        if (!signed) continue
        const img = new Image()
        img.src = signed.image
        await img.decode()
        image(img, x + 5, signature - 47, 240, 43)
        img.removeAttribute('src')
      }
    }
    if (!i) await withImage(Promise.resolve(logoUrl), (img) => image(img, left, 28, 148, 36))
    const photos = [...current.photos]
    for (let n = 0; n < photos.length; n += 3) {
      await Promise.all(photos.slice(n, n + 3).map(([path, tops]) =>
        withImage(resolveUrl(path), (img) => {
          for (const top of tops) image(img, columns[1] + 1, top + 7, 38, 38)
        })))
    }
    box(left, 802, right - left, 0.8, border)
    text('INOAC Exterior Systems · Component Trainer', left, 809, 8.5, false, muted)
    text(`Printed ${printed} · ID ${a.id.slice(0, 8)} · Page ${i + 1} of ${pages.length}`, right, 809, 8.5, false, muted, 'right')
    result.push(new Uint8Array(await (await jpeg(ctx.canvas)).arrayBuffer()))
  }
  return result
}
