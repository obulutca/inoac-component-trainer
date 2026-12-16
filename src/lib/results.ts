/**
 * Exam results and reports (phase 5). Both are switched off until an admin turns them on.
 * Saving goes through the save_attempt database function; only admins can read results.
 */
import { supabase } from './supabase'

export type Mode = 'exam' | 'practice'

export type SignatureRole = 'operator' | 'trainer'
export interface AttemptSignature {
  attempt_id: string
  role: SignatureRole
  image: string
  signer_name: string
  signed_at: string
  signed_by: string | null
}

export async function loadSignatures(id: string): Promise<AttemptSignature[]> {
  const { data, error } = await supabase.from('attempt_signatures').select('*').eq('attempt_id', id)
  if (error) throw error
  return (data ?? []) as AttemptSignature[]
}

export async function saveSignature(id: string, role: SignatureRole, name: string, image: string): Promise<AttemptSignature> {
  const { data, error } = await supabase.from('attempt_signatures')
    .insert({ attempt_id: id, role, signer_name: name.trim(), image }).select().single()
  if (error) throw error
  return data as AttemptSignature
}

export async function removeSignature(signature: AttemptSignature) {
  // Do not delete a newer signature that another admin saved in the meantime.
  const { data, error } = await supabase.from('attempt_signatures').delete()
    .eq('attempt_id', signature.attempt_id).eq('role', signature.role).eq('signed_at', signature.signed_at)
    .select('role').single()
  if (error || !data) throw new Error('Could not remove the signature. Reopen the report and try again.')
}

export interface Operator {
  id: string
  name: string
  badge: string | null
  created_at: string
}

/** Who is answering: typed by the supervisor at the start. Found or added when the result is saved. */
export interface OperatorInput {
  name: string
  badge: string
}

export interface AnswerRecord {
  seq: number
  kind: string
  question: string
  parent_id: string | null
  subject_id: string | null
  correct_id: string | null
  picked_id: string | null
  parent_label: string | null
  correct_label: string | null
  picked_label: string | null
  is_right: boolean
  ms: number | null
}

export interface Attempt {
  id: string
  mode: Mode
  operator_id: string
  run_by: string | null
  scope: string[]
  scope_label: string | null
  seconds: number | null
  correct: number
  total: number
  pass_mark: number | null
  passed: boolean | null
  started_at: string | null
  finished_at: string
  run_by_name?: string | null
}

export interface SavedAttempt {
  id: string
  correct: number
  total: number
  pass_mark: number | null
  passed: boolean | null
}

export function operatorLabel(o: { name: string; badge: string | null }): string {
  return o.badge ? `${o.name} · ${o.badge}` : o.name
}

export async function listOperators(): Promise<Operator[]> {
  const { data, error } = await supabase.from('operators').select('id,name,badge,created_at').order('name').limit(5000)
  if (error) throw error
  return (data ?? []) as Operator[]
}

export async function saveAttempt(input: {
  mode: Mode
  operator: OperatorInput
  scope: string[]
  scopeLabel: string
  seconds: number
  startedAt: string
  answers: AnswerRecord[]
}): Promise<SavedAttempt> {
  const { data, error } = await supabase.rpc('save_attempt', {
    p: {
      mode: input.mode,
      operator: { name: input.operator.name.trim(), badge: input.operator.badge.trim() },
      scope: input.scope,
      scope_label: input.scopeLabel,
      seconds: input.seconds,
      started_at: input.startedAt,
      answers: input.answers,
    },
  })
  if (error) throw error
  const saved = data as SavedAttempt | null
  if (!saved || typeof saved.id !== 'string' || !saved.id.trim() ||
      saved.total !== input.answers.length || saved.correct !== input.answers.filter((x) => x.is_right).length ||
      (input.mode === 'exam'
        ? typeof saved.pass_mark !== 'number' || !Number.isInteger(saved.pass_mark) || saved.pass_mark < 1 ||
          saved.pass_mark > 100 || saved.passed !== (saved.correct * 100 >= saved.pass_mark * saved.total)
        : saved.pass_mark !== null || saved.passed !== null)) {
    throw new Error('Could not confirm the save.')
  }
  return saved
}

// ---------------------------------------------------------------------------
// Settings (admin)
// ---------------------------------------------------------------------------

export async function setSetting(key: 'exam_enabled' | 'reports_enabled' | 'exam_pass_mark', value: boolean | number): Promise<void> {
  const { error } = await supabase.from('settings').upsert({ key, value })
  if (error) throw error
}

export function passMarkOf(settings: Record<string, unknown>): number {
  const n = Number(settings.exam_pass_mark)
  return Number.isFinite(n) && n >= 1 && n <= 100 ? Math.round(n) : 80
}

// ---------------------------------------------------------------------------
// Reports (admin)
// ---------------------------------------------------------------------------

const PAGE = 1000

async function readPaged<T>(table: 'attempts' | 'attempt_answers', cols: string, since: string | null): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += PAGE) {
    let q = supabase.from(table).select(cols).order('id').range(from, from + PAGE - 1)
    if (since && table === 'attempts') q = q.gte('finished_at', since)
    const { data, error } = await q
    if (error) throw error
    rows.push(...((data ?? []) as unknown as T[]))
    if (!data || data.length < PAGE) return rows
  }
}

export interface ReportData {
  operators: Operator[]
  attempts: Attempt[]
  answers: (AnswerRecord & { attempt_id: string })[]
}

const ATTEMPT_COLS =
  'id,mode,operator_id,run_by,scope,scope_label,seconds,correct,total,pass_mark,passed,started_at,finished_at,runner:profiles!attempts_run_by_fkey(display_name)'
const ANSWER_COLS =
  'attempt_id,seq,kind,question,parent_id,subject_id,correct_id,picked_id,parent_label,correct_label,picked_label,is_right,ms'

/** Everything the reports page shows. `since` limits attempts to a period (ISO date), null = all. */
export async function loadReport(since: string | null): Promise<ReportData> {
  const [operators, rawAttempts] = await Promise.all([
    listOperators(),
    readPaged<Attempt & { runner: { display_name: string | null } | null }>('attempts', ATTEMPT_COLS, since),
  ])
  const attempts = rawAttempts
    .map(({ runner, ...a }) => ({ ...a, run_by_name: runner?.display_name ?? null }))
    .sort((a, b) => b.finished_at.localeCompare(a.finished_at))
  const keep = new Set(attempts.map((a) => a.id))
  const answers = (await readPaged<AnswerRecord & { attempt_id: string }>('attempt_answers', ANSWER_COLS, null)).filter((x) =>
    keep.has(x.attempt_id),
  )
  return { operators, attempts, answers }
}

/** One saved result with its operator and answers, for the printable report. */
export async function loadAttempt(id: string): Promise<{ attempt: Attempt; operator: Operator | null; answers: AnswerRecord[] }> {
  const { data, error } = await supabase.from('attempts').select(ATTEMPT_COLS).eq('id', id).maybeSingle()
  if (error) throw error
  if (!data) throw new Error('This result was not found. It may have been deleted.')
  const { runner, ...attempt } = data as unknown as Attempt & { runner: { display_name: string | null } | null }
  const [op, ans] = await Promise.all([
    supabase.from('operators').select('id,name,badge,created_at').eq('id', attempt.operator_id).maybeSingle(),
    supabase.from('attempt_answers').select(ANSWER_COLS).eq('attempt_id', id).order('seq'),
  ])
  if (op.error) throw op.error
  if (ans.error) throw ans.error
  return {
    attempt: { ...attempt, run_by_name: runner?.display_name ?? null },
    operator: (op.data as Operator | null) ?? null,
    answers: (ans.data ?? []) as unknown as AnswerRecord[],
  }
}

export async function deleteAttempt(id: string): Promise<void> {
  const { error } = await supabase.from('attempts').delete().eq('id', id)
  if (error) throw error
}

export async function updateOperator(id: string, name: string, badge: string | null): Promise<void> {
  const { error } = await supabase.from('operators').update({ name: name.trim(), badge: badge?.trim() || null }).eq('id', id)
  if (error) throw error
}

export async function countOperatorResults(id: string): Promise<number> {
  const { count, error } = await supabase.from('attempts').select('id', { count: 'exact', head: true }).eq('operator_id', id)
  if (error) throw error
  if (count == null) throw new Error('Could not count saved results.')
  return count
}

export async function deleteOperator(id: string): Promise<void> {
  const { error } = await supabase.from('operators').delete().eq('id', id)
  if (error) throw error
}
