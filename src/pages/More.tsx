import { Link } from 'react-router'
import { IconLogout, IconSettings, IconShieldCheck, IconUpload, IconUsers } from '../components/icons'
import { useAuth } from '../lib/auth'

/** Phone-only menu behind the "More" tab. */
export function More() {
  const { profile, isAdmin, canEdit, signOut } = useAuth()
  const row = 'flex min-h-14 items-center gap-3 rounded-2xl bg-panel px-4 font-bold hover:bg-panel2'
  return (
    <div className="flex flex-col gap-3">
      <div className="mb-2 rounded-3xl bg-panel2 p-5">
        <div className="text-xl font-extrabold">{profile?.display_name}</div>
        <div className="text-mute">{profile?.email}</div>
        <div className="mt-1 text-sm font-bold text-sun-soft capitalize">{profile?.role}</div>
      </div>
      {isAdmin && (
        <Link to="/check" className={row}>
          <IconShieldCheck /> Check
        </Link>
      )}
      {canEdit && (
        <Link to="/import" className={row}>
          <IconUpload /> Import from Excel
        </Link>
      )}
      {isAdmin && (
        <>
          <Link to="/users" className={row}>
            <IconUsers /> Users
          </Link>
          <Link to="/settings" className={row}>
            <IconSettings /> Settings
          </Link>
        </>
      )}
      <button type="button" onClick={() => void signOut()} className={`${row} cursor-pointer text-left`}>
        <IconLogout /> Sign out
      </button>
    </div>
  )
}
