/**
 * Made-up data for looking at every screen without the real database (screenshots, design reviews).
 * Nothing here is company data: customers, programs and parts are invented; photos are the sample drawings.
 */
type Row = Record<string, unknown>

// Keep the sample report inside the default date window.
const today = new Date()
const day = (n: number, h = 9) => new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + n - 14, h, 15)).toISOString()

export const profiles: Row[] = [
  { id: 'u-admin', email: 'admin@example.com', display_name: 'Alex Admin', role: 'admin', created_at: day(5) },
  { id: 'u-editor', email: 'editor@example.com', display_name: 'Eda Editor', role: 'editor', created_at: day(6) },
  { id: 'u-new', email: 'new@example.com', display_name: 'New Person', role: 'pending', created_at: day(12) },
]

export const entity_types: Row[] = [
  { id: 'T1', key: 'customers', label: 'Customer', label_plural: 'Customers', code_label: 'Customer code', quiz_names: true, sort: 1 },
  { id: 'T2', key: 'program', label: 'Program', label_plural: 'Programs', code_label: 'Program code', quiz_names: true, sort: 2 },
  { id: 'T3', key: 'component', label: 'Component', label_plural: 'Components', code_label: 'Part number', quiz_names: false, sort: 3 },
]

export const field_defs: Row[] = [
  { id: 'F1', entity_type_id: 'T2', key: 'kind', label: 'Type', kind: 'choice', options: ['Spoiler', 'Wing', 'Other'], required: false, quizzable: true, sort: 1 },
  { id: 'F2', entity_type_id: 'T3', key: 'kind', label: 'Type', kind: 'choice', options: ['Stud', 'Nut', 'Clip', 'Retainer', 'Grommet', 'Tape'], required: false, quizzable: true, sort: 1 },
  { id: 'F3', entity_type_id: 'T3', key: 'colour', label: 'Colour', kind: 'text', options: [], required: false, quizzable: false, sort: 2 },
]

export const relation_types: Row[] = [
  { id: 'R1', parent_type_id: 'T2', child_type_id: 'T3', has_qty: true },
  { id: 'R2', parent_type_id: 'T1', child_type_id: 'T2', has_qty: false },
]

export const settings: Row[] = [
  { key: 'exam_enabled', value: true },
  { key: 'reports_enabled', value: true },
  { key: 'exam_pass_mark', value: 80 },
]

const item = (id: string, type_id: string, name: string, code: string | null, data: Row = {}, status = 'verified'): Row => ({
  id,
  type_id,
  name,
  code,
  data,
  status,
  first_verified_at: status === 'verified' || id === 'k10' ? day(10) : null,
  is_sample: false,
  created_at: day(10),
  updated_at: day(11),
})

export const items: Row[] = [
  item('c1', 'T1', 'Customer A', 'CA'),
  item('c2', 'T1', 'Customer B', 'CB'),
  item('c3', 'T1', 'Customer C', 'CC'),
  item('p1', 'T2', '101 Spoiler', 'P101', { kind: 'Spoiler' }),
  item('p2', 'T2', '101 Wing', 'P101W', { kind: 'Wing' }),
  item('p3', 'T2', '204 Spoiler', 'P204', { kind: 'Spoiler' }),
  item('p4', 'T2', '315 Spoiler', 'P315', { kind: 'Spoiler' }),
  item('p5', 'T2', '315 Wing', 'P315W', { kind: 'Wing' }),
  item('p6', 'T2', '428 Spoiler', 'P428', { kind: 'Spoiler' }, 'needs_check'),
  item('k1', 'T3', 'M6 Stud', '90001-A', { kind: 'Stud', colour: 'Zinc' }),
  item('k2', 'T3', 'M6 Stud long', '90001-B', { kind: 'Stud', colour: 'Zinc' }),
  item('k3', 'T3', 'White Clip - 910B', '90120', { kind: 'Clip', colour: 'White' }),
  item('k4', 'T3', 'Push nut', '90230', { kind: 'Nut' }),
  item('k5', 'T3', 'U-nut', '90231', { kind: 'Nut' }),
  item('k6', 'T3', 'White Clip - 220D', '90340', { kind: 'Clip', colour: 'White' }),
  item('k7', 'T3', 'Grommet', '90450', { kind: 'Grommet', colour: 'Black' }),
  item('k8', 'T3', 'Hex nut M6', '90232', { kind: 'Nut' }),
  item('k9', 'T3', 'Foam tape 25 mm', '90560', { kind: 'Tape' }),
  item('k10', 'T3', 'Retainer grey', '90341', { kind: 'Retainer', colour: 'Grey' }, 'needs_check'),
  item('k11', 'T3', 'Edge clip', null, { kind: 'Clip' }, 'needs_check'),
]

const photo = (item_id: string, name: string): Row => ({ id: `ph-${item_id}`, item_id, path: `sample:${name}`, thumb_path: null, sort: 0 })
export const item_photos: Row[] = [
  photo('p1', 'spoiler'),
  photo('p2', 'spoiler-light'),
  photo('p3', 'spoiler'),
  photo('p4', 'spoiler-light'),
  photo('p5', 'spoiler'),
  photo('k1', 'stud'),
  photo('k2', 'stud'),
  photo('k3', 'wclip'),
  photo('k4', 'pushnut'),
  photo('k5', 'unut'),
  photo('k6', 'retainer'),
  photo('k7', 'grommet'),
  photo('k8', 'nut'),
  photo('k9', 'tape'),
  photo('k10', 'retainer'),
]

let n = 0
const link = (relation_type_id: string, parent_id: string, child_id: string, qty: number | null = null): Row => ({
  id: `l${++n}`,
  relation_type_id,
  parent_id,
  child_id,
  qty,
  note: null,
})
export const links: Row[] = [
  link('R2', 'c1', 'p1'),
  link('R2', 'c1', 'p2'),
  link('R2', 'c2', 'p3'),
  link('R2', 'c3', 'p4'),
  link('R2', 'c3', 'p5'),
  link('R2', 'c2', 'p6'),
  link('R1', 'p1', 'k1', 4),
  link('R1', 'p1', 'k3', 6),
  link('R1', 'p1', 'k4', 2),
  link('R1', 'p1', 'k9', 1),
  link('R1', 'p2', 'k2', 4),
  link('R1', 'p2', 'k6', 8),
  link('R1', 'p2', 'k7', 2),
  link('R1', 'p3', 'k1', 6),
  link('R1', 'p3', 'k5', 4),
  link('R1', 'p3', 'k6', 10),
  link('R1', 'p4', 'k2', 4),
  link('R1', 'p4', 'k3', 8),
  link('R1', 'p4', 'k8', 4),
  link('R1', 'p5', 'k1', 2),
  link('R1', 'p5', 'k7', 4),
  link('R1', 'p5', 'k9', 2),
  link('R1', 'p6', 'k10', 6),
  link('R1', 'p6', 'k11', 4),
]

export const similar_items: Row[] = [
  { id: 's1', a_id: 'k1', b_id: 'k2', note: 'Long one: thread reaches past the second ring.' },
  { id: 's2', a_id: 'k4', b_id: 'k5', note: 'U-nut wraps around the edge; push nut is flat.' },
]

export const operators: Row[] = [
  { id: 'o1', name: 'Sam Lee', badge: '1042', created_at: day(11) },
  { id: 'o2', name: 'Şükrü Öztürk İğdeli', badge: '1107', created_at: day(11) },
  { id: 'o3', name: 'Jon Park', badge: null, created_at: day(12) },
  { id: 'o4', name: 'Priya Shah', badge: '1219', created_at: day(12) },
]

const parentLabel: Record<string, string> = { p1: '101 Spoiler', p2: '101 Wing', p3: '204 Spoiler', p4: '315 Spoiler', p5: '315 Wing' }
const partLabel = Object.fromEntries(items.filter((i) => i.type_id === 'T3').map((i) => [String(i.id), String(i.name)]))

type Spec = [string, string, string | null, string] // parent, right part, picked part (null = no answer), kind
const answerSets: Spec[] = [
  ['p1', 'k1', 'k1', 'identify'],
  ['p1', 'k3', 'k3', 'part_on_parent'],
  ['p2', 'k2', 'k1', 'identify'],
  ['p3', 'k5', 'k4', 'part_on_parent'],
  ['p3', 'k6', 'k6', 'which_parent'],
  ['p4', 'k8', 'k8', 'identify'],
  ['p4', 'k3', 'k3', 'true_false'],
  ['p5', 'k7', null, 'quantity'],
  ['p5', 'k9', 'k9', 'part_on_parent'],
  ['p2', 'k6', 'k6', 'identify'],
]

export const attempts: Row[] = []
export const attempt_answers: Row[] = []

function addAttempt(id: string, mode: string, operator_id: string, d: number, wrongEvery: number, total: number) {
  let correct = 0
  for (let i = 0; i < total; i++) {
    const [p, right, picked0, kind] = answerSets[i % answerSets.length]
    const forceRight = i % wrongEvery !== 0
    const picked = forceRight ? right : picked0
    const isRight = picked === right
    if (isRight) correct++
    const question =
      kind === 'identify'
        ? 'Which part is this?'
        : kind === 'part_on_parent'
          ? `Which part goes on ${parentLabel[p]}?`
          : kind === 'which_parent'
            ? `Which program uses ${partLabel[right]}?`
            : kind === 'quantity'
              ? `How many ${partLabel[right]} go on ${parentLabel[p]}?`
              : `${partLabel[right]} goes on ${parentLabel[p]}.`
    const correctId = kind === 'which_parent' ? p : kind === 'quantity' || kind === 'true_false' ? null : right
    const correctLabel = kind === 'quantity' ? String(links.find((l) => l.parent_id === p && l.child_id === right)?.qty)
      : kind === 'true_false' ? 'True' : kind === 'which_parent' ? parentLabel[p] : partLabel[right]
    attempt_answers.push({
      attempt_id: id,
      seq: i + 1,
      kind,
      question,
      parent_id: kind === 'identify' ? null : p,
      subject_id: right,
      correct_id: correctId,
      picked_id: picked ? (isRight ? correctId : picked) : null,
      parent_label: kind === 'identify' ? null : parentLabel[p],
      correct_label: correctLabel,
      picked_label: picked ? (isRight ? correctLabel : partLabel[picked]) : null,
      is_right: isRight,
      ms: 3000 + ((i * 1700) % 9000),
    })
  }
  const pass = mode === 'exam' ? 80 : null
  attempts.push({
    id,
    mode,
    operator_id,
    run_by: 'u-admin',
    scope: ['p1', 'p2', 'p3', 'p4', 'p5'],
    scope_label: '101 Spoiler, 101 Wing, 204 Spoiler, 315 Spoiler, 315 Wing',
    seconds: 20,
    correct,
    total,
    pass_mark: pass,
    passed: pass === null ? null : (correct * 100) / total >= pass,
    started_at: new Date(Date.parse(day(d, 13)) - total * 9000).toISOString(),
    finished_at: day(d, 13),
    runner: { display_name: 'Alex Admin' },
  })
}

addAttempt('a1000000-0000-4000-8000-000000000001', 'exam', 'o1', 12, 2, 10)
addAttempt('a1000000-0000-4000-8000-000000000002', 'exam', 'o2', 12, 5, 20)
addAttempt('a1000000-0000-4000-8000-000000000003', 'practice', 'o3', 11, 3, 10)
addAttempt('a1000000-0000-4000-8000-000000000004', 'exam', 'o4', 13, 10, 20)
addAttempt('a1000000-0000-4000-8000-000000000005', 'exam', 'o3', 13, 4, 10)
addAttempt('a1000000-0000-4000-8000-000000000006', 'practice', 'o1', 13, 3, 10)
