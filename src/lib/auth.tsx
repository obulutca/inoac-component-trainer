import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'
import type { Profile } from './types'

interface AuthState {
  session: Session | null
  profile: Profile | null
  loading: boolean
  isAdmin: boolean
  canEdit: boolean
  refreshProfile: () => Promise<void>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

async function fetchProfile(session: Session | null): Promise<Profile | null> {
  if (!session) return null
  const { data } = await supabase.from('profiles').select('*').eq('id', session.user.id).maybeSingle()
  return (data as Profile | null) ?? null
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)

  const userId = useRef<string | null | undefined>(undefined)

  useEffect(() => {
    let alive = true
    supabase.auth.getSession().then(async ({ data }) => {
      const p = await fetchProfile(data.session)
      if (!alive) return
      userId.current = data.session?.user.id ?? null
      setSession(data.session)
      setProfile(p)
      setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next)
      const nextId = next?.user.id ?? null
      if (userId.current === undefined || nextId === userId.current) return
      // A different person signed in or out: load their profile before showing anything.
      userId.current = nextId
      setLoading(true)
      // Supabase advises not to await its own calls inside this callback.
      window.setTimeout(() => {
        fetchProfile(next).then((p) => {
          if (!alive) return
          setProfile(p)
          setLoading(false)
        })
      }, 0)
    })
    return () => {
      alive = false
      sub.subscription.unsubscribe()
    }
  }, [])

  const role = profile?.role
  const value: AuthState = {
    session,
    profile,
    loading,
    isAdmin: role === 'admin',
    canEdit: role === 'admin' || role === 'editor',
    refreshProfile: async () => setProfile(await fetchProfile(session)),
    signOut: async () => {
      await supabase.auth.signOut()
      setProfile(null)
    },
  }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
