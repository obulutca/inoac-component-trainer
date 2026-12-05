import { useState } from 'react'
import { Logo } from '../components/Logo'
import { Button } from '../components/ui'
import { useAuth } from '../lib/auth'

export function Pending() {
  const { profile, refreshProfile, signOut } = useAuth()
  const [checking, setChecking] = useState(false)
  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="flex w-full max-w-sm flex-col items-center gap-4 text-center">
        <Logo height={40} />
        <h1 className="text-[28px] leading-tight font-extrabold">Waiting for approval</h1>
        <p className="text-mute">
          Your account {profile?.email ? `(${profile.email}) ` : ''}is created. An admin needs to approve it before you can
          see programs and parts.
        </p>
        <Button
          variant="azure"
          className="h-12 w-full"
          disabled={checking}
          onClick={async () => {
            setChecking(true)
            await refreshProfile()
            setChecking(false)
          }}
        >
          {checking ? 'Checking…' : 'Check again'}
        </Button>
        <Button variant="ghost" className="w-full" onClick={() => void signOut()}>
          Sign out
        </Button>
      </div>
    </div>
  )
}

export function NotConfigured() {
  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="flex max-w-md flex-col items-center gap-4 text-center">
        <Logo height={40} />
        <h1 className="text-[28px] leading-tight font-extrabold">Almost ready</h1>
        <p className="text-mute">
          The app is not connected to its database yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to the .env file
          and start it again.
        </p>
      </div>
    </div>
  )
}

export function FullLoading() {
  return (
    <div className="flex min-h-screen items-center justify-center">
      <div className="animate-pulse">
        <Logo height={40} />
      </div>
    </div>
  )
}
