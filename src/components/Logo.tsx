import logoUrl from '../assets/inoac-logo.png'

/**
 * INOAC Exterior Systems logo on a white nameplate.
 * The logo is used as supplied (white background); the plate keeps its colours right on the dark screens.
 */
export function Logo({ height = 26, className = '' }: { height?: number; className?: string }) {
  const pad = Math.max(4, Math.round(height * 0.32))
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-xl bg-white ${className}`}
      style={{ padding: `${pad}px ${Math.round(pad * 1.4)}px` }}
    >
      <img src={logoUrl} alt="INOAC Exterior Systems" className="block w-auto max-w-full" style={{ height }} />
    </span>
  )
}
