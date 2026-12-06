import { useCallback, useEffect, useState } from 'react'
import { Button, ErrorBox, Loading, PageHeader } from '../components/ui'
import { useAuth } from '../lib/auth'
import { errorText, listProfiles, setRole } from '../lib/data'
import type { Profile, Role } from '../lib/types'

const ROLES: Array<{ role: Role; label: string; help: string }> = [
  { role: 'pending', label: 'Waiting', help: 'Cannot see anything yet' },
  { role: 'viewer', label: 'Viewer', help: 'Can look and run practice' },
  { role: 'editor', label: 'Editor', help: 'Can add and change records' },
  { role: 'admin', label: 'Admin', help: 'Everything, including users and settings' },
]

export function Users() {
  const { profile: me } = useAuth()
  const [list, setList] = useState<Profile[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    listProfiles().then(setList, (e) => setError(errorText(e)))
  }, [])
  useEffect(load, [load])

  async function change(p: Profile, role: Role) {
    setError(null)
    try {
      await setRole(p.id, role)
      setList((prev) => prev?.map((x) => (x.id === p.id ? { ...x, role } : x)) ?? null)
    } catch (e) {
      setError(errorText(e))
    }
  }

  const sorted = [...(list ?? [])].sort((a, b) => Number(b.role === 'pending') - Number(a.role === 'pending'))

  return (
    <div>
      <PageHeader
        title="Users"
        sub="People create their own account on the sign-in page. Approve them here and choose what they may do."
      />
      {error && <ErrorBox>{error}</ErrorBox>}
      {!list && !error && <Loading />}
      <div className="flex flex-col gap-3">
        {sorted.map((p) => (
          <div key={p.id} className={`flex flex-wrap items-center gap-3 rounded-2xl p-4 ${p.role === 'pending' ? 'bg-sun/15 ring-2 ring-sun/50' : 'bg-panel'}`}>
            <div className="min-w-0 flex-1">
              <div className="truncate text-lg font-extrabold">
                {p.display_name || 'No name'} {p.id === me?.id && <span className="text-sm font-medium text-mute">(you)</span>}
              </div>
              <div className="truncate text-sm text-mute">{p.email}</div>
            </div>
            {p.role === 'pending' && (
              <Button variant="jade" onClick={() => void change(p, 'editor')}>
                Approve as editor
              </Button>
            )}
            <label className="sr-only" htmlFor={`role-${p.id}`}>
              Role of {p.display_name}
            </label>
            <select
              id={`role-${p.id}`}
              value={p.role}
              disabled={p.id === me?.id}
              onChange={(e) => void change(p, e.target.value as Role)}
              className="h-11 w-full min-w-0 max-w-full cursor-pointer truncate sm:w-auto rounded-xl border-2 border-line bg-deep px-3 text-base font-bold disabled:cursor-not-allowed disabled:opacity-60"
            >
              {ROLES.map((r) => (
                <option key={r.role} value={r.role}>
                  {r.label} — {r.help}
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>
    </div>
  )
}
