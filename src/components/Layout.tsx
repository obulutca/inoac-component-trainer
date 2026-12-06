import { useEffect, useState, type ReactNode } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router'
import { useAuth } from '../lib/auth'
import { countWaiting, WAITING_CHANGED } from '../lib/data'
import { quickAddType, useStructure } from '../lib/structure'
import {
  IconChart,
  IconExam,
  IconLayers,
  IconLogout,
  IconMore,
  IconPart,
  IconPlay,
  IconPlus,
  IconSettings,
  IconShieldCheck,
  IconUpload,
  IconUsers,
} from './icons'
import { Logo } from './Logo'

function sideLink(active: boolean) {
  return `flex h-11 items-center gap-3 rounded-full px-4 font-medium transition ${
    active ? 'bg-white font-bold text-ground' : 'text-white hover:bg-panel2'
  }`
}

function Modes() {
  const { settings } = useStructure()
  const row = (label: string, on: boolean) => (
    <div className="flex items-center gap-2">
      <span className={`h-2.5 w-2.5 rounded-full ${on ? 'bg-jade-bright' : 'bg-[#6f7bbf]'}`} />
      {label}
      <span className={`ml-auto ${on ? 'font-bold text-jade-bright' : 'text-mute'}`}>{on ? 'On' : 'Off'}</span>
    </div>
  )
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-panel2 p-3.5 text-sm">
      <div className="font-bold">Modes</div>
      {row('Practice', true)}
      {row('Exam', settings.exam_enabled === true)}
      {row('Reports', settings.reports_enabled === true)}
    </div>
  )
}

export function Layout({ children }: { children: ReactNode }) {
  const { profile, isAdmin, canEdit, signOut } = useAuth()
  const structure = useStructure()
  const navigate = useNavigate()
  const addType = quickAddType(structure)
  const location = useLocation()
  const [waiting, setWaiting] = useState(0)

  // How many records wait for an admin; refreshed on every page change.
  useEffect(() => {
    if (!isAdmin) return
    let alive = true
    const refresh = () => {
      countWaiting()
        .then((n) => alive && setWaiting(n))
        .catch(() => {})
    }
    refresh()
    window.addEventListener(WAITING_CHANGED, refresh)
    return () => {
      alive = false
      window.removeEventListener(WAITING_CHANGED, refresh)
    }
  }, [isAdmin, location.pathname])
  const tabTypes = structure.types.slice(0, 2)

  return (
    <div className="min-h-screen lg:flex">
      {/* PC: side menu */}
      <nav className="hidden w-64 shrink-0 flex-col gap-5 bg-deep p-4 lg:sticky lg:top-0 lg:flex lg:h-screen">
        <div className="flex flex-col gap-2.5 px-1 pt-1">
          <Logo height={40} className="w-full" />
          <div className="px-1 text-[19px] leading-tight font-extrabold">Component Trainer</div>
        </div>
        <div className="flex flex-col gap-1">
          {structure.types.map((t, i) => (
            <NavLink key={t.id} to={`/t/${t.key}`} className={({ isActive }) => sideLink(isActive)}>
              {i === 0 ? <IconLayers /> : <IconPart />}
              {t.label_plural}
            </NavLink>
          ))}
          <NavLink to="/practice" className={({ isActive }) => sideLink(isActive)}>
            <IconPlay /> Practice
          </NavLink>
          {structure.settings.exam_enabled === true && (
            <NavLink to="/exam" className={({ isActive }) => sideLink(isActive)}>
              <IconExam /> Exam
            </NavLink>
          )}
          {isAdmin && structure.settings.reports_enabled === true && (
            <NavLink to="/reports" className={({ isActive }) => sideLink(isActive)}>
              <IconChart /> Reports
            </NavLink>
          )}
          {canEdit && (
            <NavLink to="/import" className={({ isActive }) => sideLink(isActive)}>
              <IconUpload /> Import
            </NavLink>
          )}
          {isAdmin && (
            <>
              <NavLink to="/check" className={({ isActive }) => sideLink(isActive)}>
                <IconShieldCheck /> Check
                {waiting > 0 && (
                  <span className="ml-auto rounded-full bg-sun px-2 py-0.5 text-xs font-extrabold text-[#241a00]">{waiting}</span>
                )}
              </NavLink>
              <NavLink to="/users" className={({ isActive }) => sideLink(isActive)}>
                <IconUsers /> Users
              </NavLink>
              <NavLink to="/settings" className={({ isActive }) => sideLink(isActive)}>
                <IconSettings /> Settings
              </NavLink>
            </>
          )}
        </div>
        {canEdit && addType && (
          <button
            type="button"
            onClick={() => navigate(`/t/${addType.key}/new`)}
            className="flex h-12 cursor-pointer items-center justify-center gap-2 rounded-2xl bg-coral-deep font-bold hover:bg-coral"
          >
            <IconPlus /> New {addType.label.toLowerCase()}
          </button>
        )}
        <div className="mt-auto flex flex-col gap-3">
          <Modes />
          <div className="flex items-center gap-2 px-1">
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-bold">{profile?.display_name}</div>
              <div className="text-xs text-mute capitalize">{profile?.role}</div>
            </div>
            <button
              type="button"
              aria-label="Sign out"
              onClick={() => void signOut()}
              className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full hover:bg-panel2"
            >
              <IconLogout />
            </button>
          </div>
        </div>
      </nav>

      {/* Phone: slim top bar */}
      <header className="pt-safe sticky top-0 z-30 flex items-center gap-2.5 bg-ground/95 px-4 pb-3 backdrop-blur lg:hidden">
        <Logo height={20} />
        <div className="truncate font-extrabold">Component Trainer</div>
      </header>

      <main className="mx-auto w-full max-w-6xl min-w-0 flex-1 px-4 pt-3 pb-28 sm:px-6 lg:px-9 lg:pt-8 lg:pb-12">{children}</main>

      {/* Phone: bottom tab bar */}
      <nav className="pb-safe fixed inset-x-0 bottom-0 z-40 flex items-end justify-around border-t border-line bg-deep px-2 pt-2 lg:hidden">
        {tabTypes.map((t, i) => (
          <NavLink
            key={t.id}
            to={`/t/${t.key}`}
            className={({ isActive }) =>
              `flex min-h-12 min-w-16 flex-col items-center justify-center gap-0.5 text-xs font-bold ${isActive ? 'text-sun-soft' : 'text-mute'}`
            }
          >
            {i === 0 ? <IconLayers /> : <IconPart />}
            {t.label_plural}
          </NavLink>
        ))}
        {canEdit && addType && (
          <button
            type="button"
            aria-label={`New ${addType.label.toLowerCase()}`}
            onClick={() => navigate(`/t/${addType.key}/new`)}
            className="-mt-6 flex h-15 w-15 cursor-pointer items-center justify-center rounded-full border-4 border-deep bg-coral-deep shadow-lg"
          >
            <IconPlus size={28} />
          </button>
        )}
        <NavLink
          to="/practice"
          className={({ isActive }) =>
            `flex min-h-12 min-w-16 flex-col items-center justify-center gap-0.5 text-xs font-bold ${isActive ? 'text-sun-soft' : 'text-mute'}`
          }
        >
          <IconPlay /> Practice
        </NavLink>
        <NavLink
          to="/more"
          className={({ isActive }) =>
            `flex min-h-12 min-w-16 flex-col items-center justify-center gap-0.5 text-xs font-bold ${isActive ? 'text-sun-soft' : 'text-mute'}`
          }
        >
          <IconMore /> More
        </NavLink>
      </nav>
    </div>
  )
}
