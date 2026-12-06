import { useState, type FormEvent } from 'react'
import { Logo } from '../components/Logo'
import { Button, ErrorBox, Field, TextInput } from '../components/ui'
import { errorText } from '../lib/data'
import { supabase } from '../lib/supabase'

export function Login() {
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setInfo(null)
    try {
      if (mode === 'in') {
        const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
        if (err) throw err.message === 'Invalid login credentials' ? new Error('Email or password is wrong.') : err
      } else {
        if (password.length < 8) throw new Error('Use at least 8 characters for the password.')
        const { data, error: err } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { name: name.trim() } },
        })
        if (err) throw err
        if (!data.session) setInfo('Account created. Open the confirmation email, then sign in here.')
      }
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="pt-safe-page flex min-h-screen items-center justify-center px-4 pb-10">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center gap-3 text-center">
          <Logo height={48} className="mb-2" />
          <h1 className="text-[32px] leading-tight font-extrabold">Component Trainer</h1>
          <p className="text-mute">Know every part on every program.</p>
        </div>
        <div className="mb-4 grid grid-cols-2 gap-1 rounded-full bg-deep p-1">
          {(['in', 'up'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`h-11 cursor-pointer rounded-full font-bold ${mode === m ? 'bg-white text-ground' : 'text-mute'}`}
            >
              {m === 'in' ? 'Sign in' : 'Create account'}
            </button>
          ))}
        </div>
        <form onSubmit={submit} className="flex flex-col gap-4 rounded-3xl bg-panel p-5">
          {mode === 'up' && (
            <Field label="Your name" htmlFor="name">
              <TextInput id="name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
            </Field>
          )}
          <Field label="Email" htmlFor="email">
            <TextInput id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
          </Field>
          <Field label="Password" htmlFor="password">
            <TextInput
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
              required
            />
          </Field>
          {error && <ErrorBox>{error}</ErrorBox>}
          {info && <div className="rounded-2xl bg-jade px-4 py-3 font-bold">{info}</div>}
          <Button type="submit" variant="primary" className="h-14 text-lg" disabled={busy}>
            {busy ? 'Please wait…' : mode === 'in' ? 'Sign in' : 'Create account'}
          </Button>
          {mode === 'up' && <p className="text-sm text-mute">An admin approves new accounts before they can see anything.</p>}
        </form>
      </div>
    </div>
  )
}
