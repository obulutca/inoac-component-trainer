import { useEffect, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react'
import { IconMinus, IconPlus, IconX } from './icons'
import type { Status } from '../lib/types'

type Variant = 'primary' | 'secondary' | 'ghost' | 'azure' | 'danger' | 'jade'

const variants: Record<Variant, string> = {
  primary: 'bg-coral-deep text-white hover:bg-coral',
  secondary: 'bg-panel2 text-white hover:bg-line',
  ghost: 'bg-transparent text-white hover:bg-panel2',
  azure: 'bg-azure text-white hover:brightness-110',
  jade: 'bg-jade text-white hover:brightness-110',
  danger: 'bg-transparent text-rose border-2 border-rose/50 hover:bg-rose/10',
}

export function Button({
  variant = 'secondary',
  className = '',
  type = 'button',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type={type}
      className={`inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-2xl px-4 font-bold transition disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${className}`}
      {...rest}
    />
  )
}

export function TextInput({ className = '', ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={`h-12 w-full rounded-xl border-2 border-line bg-deep px-3 text-base text-white placeholder:text-mute/70 focus:border-azure focus:outline-none ${className}`}
      {...rest}
    />
  )
}

export function Field({ label, hint, htmlFor, children }: { label: string; hint?: string; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-sm font-bold">
        {label} {hint && <span className="font-normal text-mute">{hint}</span>}
      </label>
      {children}
    </div>
  )
}

export function Chip({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={`h-11 shrink-0 cursor-pointer rounded-full border-2 px-4 text-[15px] font-bold transition ${
        selected ? 'border-azure bg-azure text-white' : 'border-line bg-panel text-white hover:border-mute'
      }`}
    >
      {children}
    </button>
  )
}

export function StatusPill({ status }: { status: Status }) {
  return status === 'verified' ? (
    <span className="inline-block whitespace-nowrap rounded-full bg-jade/25 px-2.5 py-1 text-xs font-bold text-jade-bright">Verified</span>
  ) : (
    <span className="inline-block whitespace-nowrap rounded-full bg-sun/20 px-2.5 py-1 text-xs font-bold text-sun-soft">Needs check</span>
  )
}

export function SamplePill() {
  return <span className="inline-block rounded-full bg-white/10 px-2.5 py-1 text-xs font-bold text-mute">Sample</span>
}

export function Stepper({ value, onChange, min = 0, label }: { value: number | null; onChange: (v: number) => void; min?: number; label: string }) {
  return (
    <div className="flex items-center" role="group" aria-label={label}>
      <button
        type="button"
        aria-label={`Less ${label}`}
        disabled={value === null}
        onClick={() => onChange(Math.max(min, (value ?? min) - 1))}
        className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full text-sun-soft hover:bg-panel2"
      >
        <IconMinus />
      </button>
      <input
        aria-label={label}
        inputMode="numeric"
        value={value ?? ''}
        placeholder="Unknown"
        onChange={(e) => {
          const n = parseInt(e.target.value.replace(/\D/g, ''), 10)
          onChange(Number.isFinite(n) ? Math.max(min, n) : min)
        }}
        className="h-11 w-22 bg-transparent text-center text-lg font-extrabold placeholder:text-base placeholder:text-mute"
      />
      <button
        type="button"
        aria-label={`More ${label}`}
        onClick={() => onChange((value ?? 0) + 1)}
        className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full text-sun-soft hover:bg-panel2"
      >
        <IconPlus />
      </button>
    </div>
  )
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="flex max-h-[88vh] w-full max-w-lg flex-col rounded-t-3xl bg-panel sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-2">
          <h2 className="text-xl font-extrabold">{title}</h2>
          <button type="button" aria-label="Close" onClick={onClose} className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full hover:bg-panel2">
            <IconX />
          </button>
        </div>
        <div className="overflow-y-auto px-5 pb-5">{children}</div>
      </div>
    </div>
  )
}

export function Confirm({
  title,
  body,
  confirmLabel,
  onConfirm,
  onClose,
  busy,
}: {
  title: string
  body: ReactNode
  confirmLabel: string
  onConfirm: () => void
  onClose: () => void
  busy?: boolean
}) {
  return (
    <Modal title={title} onClose={onClose}>
      <div className="flex flex-col gap-5">
        <div className="text-mute">{body}</div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={onConfirm} disabled={busy}>
            {busy ? 'Working…' : confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

export function ErrorBox({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="rounded-2xl border-2 border-rose/50 bg-rose/10 px-4 py-3 text-[15px]">
      {children}
    </div>
  )
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return <div className="animate-pulse py-10 text-center font-medium text-mute">{label}</div>
}

export function PageHeader({ title, sub, back, actions }: { title: ReactNode; sub?: ReactNode; back?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
      <div className="flex min-w-0 items-center gap-3">
        {back}
        <div className="min-w-0">
          <h1 className="text-[28px] leading-tight font-extrabold break-words sm:text-[34px]">{title}</h1>
          {sub && <div className="mt-1 text-mute">{sub}</div>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}
