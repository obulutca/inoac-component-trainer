import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL ?? ''
const key = import.meta.env.VITE_SUPABASE_ANON_KEY ?? ''

/** False until .env (or the GitHub build secrets) hold the Supabase URL and key. */
export const isConfigured = url.startsWith('http') && key.length > 20

export const supabase = createClient(
  isConfigured ? url : 'http://localhost:54321',
  isConfigured ? key : 'missing-key',
  { auth: { persistSession: true, autoRefreshToken: true } },
)
