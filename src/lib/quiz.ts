/**
 * Practice questions made automatically from the records.
 * Works on any relation type (default: Program -> Component); only verified records are used.
 * Wrong answers are picked from look-alikes first (same type and same choice fields, e.g. two clips).
 */
import type { EntityType, FieldDef, Item, Link, RelationType, Similar } from './types'

export type QuestionKind = 'part_on_parent' | 'identify' | 'which_parent' | 'true_false' | 'quantity'
export type OptionLayout = 'photos' | 'text' | 'numbers' | 'truefalse'

export interface Option {
  key: string
  label: string
  photoOnly?: boolean
  sub?: string
  item?: Item
}

export interface Question {
  id: string
  kind: QuestionKind
  title: string
  /** The program (parent) the question is about, shown as a chip. */
  parent?: Item
  hideParentLabel?: boolean
  /** Office wording for the saved result only. */
  officeQuestion?: string
  /** The part (or other record) shown big above the answers. */
  subject?: Item
  /** Hide the subject's code and name (when naming it is the question). */
  hideSubjectLabel?: boolean
  statement?: string
  layout: OptionLayout
  options: Option[]
  correct: string
  explain: string
  /** Extra words for a wrong answer that is a known look-alike of the right one (by option key). */
  tips?: Record<string, string>
}

export interface QuizData {
  photoOnly: Set<string>
  types: EntityType[]
  fields: FieldDef[]
  relations: RelationType[]
  /** Verified records only. */
  items: Map<string, Item>
  /** Links whose both ends are verified. */
  links: Link[]
  /** Look-alike pairs between verified records: id -> (other id -> tip). */
  similar: Map<string, Map<string, string | null>>
}

export interface RoundOptions {
  count: number
  /** Parent ids to practise; empty = everything. */
  scope: string[]
}

const WEIGHTS: Array<[QuestionKind, number]> = [
  ['part_on_parent', 30],
  ['true_false', 20],
  ['which_parent', 20],
  ['identify', 15],
  ['quantity', 15],
]

export function prepareQuizData(
  types: EntityType[],
  fields: FieldDef[],
  relations: RelationType[],
  allItems: Item[],
  allLinks: Link[],
  pairs: Similar[] = [],
): QuizData {
  const photoOnly = new Set(types.filter((t) => t.quiz_names === false).map((t) => t.id))
  // Filter before building links, distractors and readiness counts.
  const items = new Map(allItems
    .filter((i) => i.status === 'verified' && (!photoOnly.has(i.type_id) || !!i.photos[0]?.path))
    .map((i) => [i.id, i]))
  const links = allLinks.filter((l) => items.has(l.parent_id) && items.has(l.child_id))
  const similar = new Map<string, Map<string, string | null>>()
  for (const p of pairs) {
    if (!items.has(p.a_id) || !items.has(p.b_id)) continue
    for (const [x, y] of [
      [p.a_id, p.b_id],
      [p.b_id, p.a_id],
    ]) {
      if (!similar.has(x)) similar.set(x, new Map())
      similar.get(x)!.set(y, p.note?.trim() || null)
    }
  }
  return { types, fields, relations, items, links, similar, photoOnly }
}

/** "W18 and W20 look alike. W20 has longer legs." when the two are a known pair, else null. */
export function lookAlikeTip(data: QuizData, a: Item, b: Item): string | null {
  // Free-text notes can contain office labels too.
  if (data.photoOnly.has(a.type_id) || data.photoOnly.has(b.type_id)) return null
  const pair = data.similar.get(a.id)
  if (!pair?.has(b.id)) return null
  const note = pair.get(b.id)
  return `${codeOf(a)} and ${codeOf(b)} look alike.${note ? ` ${note}` : ''}`
}

function tipsFor(data: QuizData, right: Item, wrong: Item[]): Record<string, string> | undefined {
  const tips: Record<string, string> = {}
  for (const w of wrong) {
    const tip = lookAlikeTip(data, w, right)
    if (tip) tips[w.id] = tip
  }
  return Object.keys(tips).length ? tips : undefined
}

/** What a record is called in questions and answers: its name (the code only for old records without one). */
export function codeOf(item: Item): string {
  return item.name?.trim() || item.code?.trim() || '—'
}

function codeAndName(item: Item): string {
  const code = item.code?.trim()
  const name = item.name?.trim()
  return code && name && code.toLowerCase() !== name.toLowerCase() ? `${name} (${code})` : name || code || '—'
}

function shuffle<T>(list: T[]): T[] {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

function pick<T>(list: T[]): T | undefined {
  return list.length ? list[Math.floor(Math.random() * list.length)] : undefined
}

function lower(label: string): string {
  return label.toLowerCase()
}

function listText(codes: string[]): string {
  if (codes.length <= 1) return codes[0] ?? ''
  return `${codes.slice(0, -1).join(', ')} and ${codes[codes.length - 1]}`
}

/** A view of one relation type: who holds what, limited to the chosen scope. */
class RelationView {
  get hideParent() { return this.parentType.quiz_names === false }
  get hideChild() { return this.childType.quiz_names === false }

  parentName(parent: Item): string {
    return this.hideParent ? `this ${lower(this.parentType.label)}` : codeOf(parent)
  }

  partName(child: Item): string {
    return this.hideChild ? 'This part' : codeOf(child)
  }

  readonly parentType: EntityType
  readonly childType: EntityType
  readonly rel: RelationType
  private readonly byParent = new Map<string, Link[]>()
  private readonly byChild = new Map<string, Link[]>()
  readonly parents: Item[] = []
  readonly allParents: Item[] = []
  readonly allChildren: Item[] = []
  readonly data: QuizData

  constructor(data: QuizData, rel: RelationType, scope: Set<string>) {
    this.data = data
    this.rel = rel
    this.parentType = data.types.find((t) => t.id === rel.parent_type_id)!
    this.childType = data.types.find((t) => t.id === rel.child_type_id)!
    for (const l of data.links) {
      if (l.relation_type_id !== rel.id) continue
      if (!this.byParent.has(l.parent_id)) this.byParent.set(l.parent_id, [])
      if (!this.byChild.has(l.child_id)) this.byChild.set(l.child_id, [])
      this.byParent.get(l.parent_id)!.push(l)
      this.byChild.get(l.child_id)!.push(l)
    }
    for (const item of data.items.values()) {
      if (item.type_id === rel.parent_type_id) {
        this.allParents.push(item)
        if (this.byParent.has(item.id) && (scope.size === 0 || scope.has(item.id))) this.parents.push(item)
      }
      if (item.type_id === rel.child_type_id) this.allChildren.push(item)
    }
  }

  get(id: string | undefined): Item | undefined {
    return id ? this.data.items.get(id) : undefined
  }

  linksOf(parentId: string): Link[] {
    return this.byParent.get(parentId) ?? []
  }

  usesOf(childId: string): Link[] {
    return this.byChild.get(childId) ?? []
  }

  link(parentId: string, childId: string): Link | undefined {
    return this.linksOf(parentId).find((l) => l.child_id === childId)
  }

  /** Children that appear on at least one parent in scope. */
  scopedChildren(): Item[] {
    const ids = new Set(this.parents.flatMap((p) => this.linksOf(p.id).map((l) => l.child_id)))
    return [...ids].map((id) => this.get(id)).filter((i): i is Item => !!i)
  }

  /** How alike two records look on paper: same values in their choice / yes-no fields. */
  similarity(a: Item, b: Item): number {
    // A pair someone marked as look-alikes beats any field match.
    let score = this.data.similar.get(a.id)?.has(b.id) ? 10 : 0
    for (const f of this.data.fields) {
      if (f.entity_type_id !== a.type_id || !f.quizzable) continue
      if (f.kind !== 'choice' && f.kind !== 'yesno') continue
      const va = a.data[f.key]
      if (va !== undefined && va !== null && va === b.data[f.key]) score += 1
    }
    return score
  }

  /** Up to n records from the pool, most look-alike to the target first (random among equals). */
  lookAlikes(pool: Item[], target: Item, n: number): Item[] {
    const identity = (item: Item) => this.data.photoOnly.has(item.type_id)
      ? item.photos[0].thumb_path ?? item.photos[0].path
      : codeOf(item).toLowerCase()
    const seen = new Set([identity(target)])
    const ranked = shuffle(pool)
      .map((item) => ({ item, s: this.similarity(item, target) }))
      .sort((x, y) => y.s - x.s)
    const out: Item[] = []
    for (const { item } of ranked) {
      const label = identity(item)
      if (seen.has(label)) continue // two records with the same label would make an unfair question
      seen.add(label)
      out.push(item)
      if (out.length === n) break
    }
    return out
  }
}

function qtyText(qty: number | null | undefined): string {
  return qty && qty > 0 ? ` (${qty} pcs)` : ''
}

function itemOption(item: Item, photoOnly: boolean): Option {
  if (photoOnly) return { key: item.id, label: '', photoOnly: true, item }
  const code = item.code?.trim()
  return { key: item.id, label: codeOf(item), sub: code && code.toLowerCase() !== codeOf(item).toLowerCase() ? code : undefined, item }
}

type Maker = (v: RelationView) => Question | null

const makers: Record<QuestionKind, Maker> = {
  /** Program shown -> which of these parts is on it? (4 photos) */
  part_on_parent(v) {
    const parent = pick(v.parents)
    if (!parent) return null
    const link = pick(v.linksOf(parent.id))
    const right = link && v.get(link.child_id)
    if (!link || !right) return null
    const onParent = new Set(v.linksOf(parent.id).map((l) => l.child_id))
    const wrong = v.lookAlikes(v.allChildren.filter((c) => !onParent.has(c.id)), right, 3)
    if (wrong.length < 3) return null
    return {
      id: `pp:${parent.id}:${right.id}`,
      kind: 'part_on_parent',
      title: `Which ${lower(v.childType.label)} is on ${v.parentName(parent)}?`,
      officeQuestion: `Which ${lower(v.childType.label)} is on ${codeOf(parent)}?`,
      parent,
      hideParentLabel: v.hideParent,
      layout: 'photos',
      options: shuffle([right, ...wrong]).map((item) => itemOption(item, v.hideChild)),
      correct: right.id,
      explain: `${v.hideChild ? 'This part' : codeAndName(right)} goes on ${v.parentName(parent)}${qtyText(link.qty)}.`,
      tips: v.hideParent ? undefined : tipsFor(v.data, right, wrong),
    }
  },

  /** Photo shown -> which part is this? (names) */
  identify(v) {
    if (v.hideChild) return null
    const right = pick(v.scopedChildren().filter((c) => c.photos.length > 0))
    if (!right) return null
    // Never offer a part that has the very same picture: the photo could not tell them apart.
    const picture = right.photos[0].path
    const wrong = v.lookAlikes(
      v.allChildren.filter((c) => c.id !== right.id && c.photos[0]?.path !== picture),
      right,
      3,
    )
    if (wrong.length < 3) return null
    return {
      id: `id:${right.id}`,
      kind: 'identify',
      title: `Which ${lower(v.childType.label)} is this?`,
      subject: right,
      hideSubjectLabel: true,
      layout: 'text',
      options: shuffle([right, ...wrong]).map((item) => itemOption(item, false)),
      correct: right.id,
      explain: `This is ${codeAndName(right)}.`,
      tips: tipsFor(v.data, right, wrong),
    }
  },

  /** Part shown -> which program uses it? (2 to 4 programs) */
  which_parent(v) {
    if (v.parents.length < 2) return null
    const child = pick(v.scopedChildren())
    if (!child) return null
    const users = new Set(v.usesOf(child.id).map((l) => l.parent_id))
    const scopedUsers = v.parents.filter((p) => users.has(p.id))
    const right = pick(scopedUsers)
    if (!right) return null
    const wrong = v.lookAlikes(
      v.allParents.filter((p) => !users.has(p.id)),
      right,
      3,
    )
    if (wrong.length < 1) return null
    const allUsers = v.hideParent ? [] : v.allParents.filter((p) => users.has(p.id)).map(codeOf)
    return {
      id: `wp:${child.id}:${right.id}`,
      kind: 'which_parent',
      title: `Which ${lower(v.parentType.label)} uses this ${v.hideChild ? 'part' : lower(v.childType.label)}?`,
      officeQuestion: v.hideChild ? `Which ${lower(v.parentType.label)} uses ${codeOf(child)}?` : undefined,
      subject: child,
      hideSubjectLabel: v.hideChild,
      layout: 'photos',
      options: shuffle([right, ...wrong]).map((item) => itemOption(item, v.hideParent)),
      correct: right.id,
      tips: v.hideChild ? undefined : tipsFor(v.data, right, wrong),
      explain:
        allUsers.length > 1
          ? `${v.partName(child)} goes on ${listText(allUsers)}.`
          : `${v.partName(child)} goes on ${v.parentName(right)}${qtyText(v.link(right.id, child.id)?.qty)}.`,
    }
  },

  /** "Part X goes on program Y" -> true or false */
  true_false(v) {
    const parent = pick(v.parents)
    if (!parent) return null
    const onParent = v.linksOf(parent.id)
    const truth = Math.random() < 0.5
    let child: Item | undefined
    if (truth) {
      child = v.get(pick(onParent)?.child_id)
    } else {
      // A believable lie: a part that is used somewhere else and looks like one on this program.
      const onIds = new Set(onParent.map((l) => l.child_id))
      const usedElsewhere = v.allChildren.filter((c) => !onIds.has(c.id) && v.usesOf(c.id).length > 0)
      const pool = usedElsewhere.length ? usedElsewhere : v.allChildren.filter((c) => !onIds.has(c.id))
      const anchor = v.get(pick(onParent)?.child_id)
      child = anchor ? v.lookAlikes(pool, anchor, 1)[0] : pick(pool)
    }
    if (!child) return null
    const elsewhere = v.hideParent ? [] : v.allParents.filter((p) => v.link(p.id, child!.id)).map(codeOf)
    const twin = truth || v.hideChild || v.hideParent
      ? undefined
      : onParent.map((l) => v.get(l.child_id)).find((c) => c && v.data.similar.get(child!.id)?.has(c.id))
    const twinTip = twin ? ` ${lookAlikeTip(v.data, child, twin)} ${codeOf(twin)} is the one on ${codeOf(parent)}.` : ''
    return {
      id: `tf:${parent.id}:${child.id}`,
      kind: 'true_false',
      title: 'True or false?',
      parent,
      subject: child,
      hideSubjectLabel: v.hideChild,
      hideParentLabel: v.hideParent,
      statement: `${v.partName(child)} goes on ${v.parentName(parent)}.`,
      officeQuestion: `${codeOf(child)} goes on ${codeOf(parent)}.`,
      layout: 'truefalse',
      options: [
        { key: 'true', label: 'True' },
        { key: 'false', label: 'False' },
      ],
      correct: truth ? 'true' : 'false',
      explain: truth
        ? `Yes. ${v.partName(child)} goes on ${v.parentName(parent)}${qtyText(v.link(parent.id, child.id)?.qty)}.`
        : `No. ${v.partName(child)} is not on ${v.parentName(parent)}.${elsewhere.length ? ` It goes on ${listText(elsewhere)}.` : ''}${twinTip}`,
    }
  },

  /** How many of this part go on the program? */
  quantity(v) {
    if (!v.rel.has_qty) return null
    const links = v.parents.flatMap((p) => v.linksOf(p.id)).filter((l) => (l.qty ?? 0) > 0)
    const link = pick(links)
    if (!link) return null
    const parent = v.get(link.parent_id)
    const child = v.get(link.child_id)
    if (!parent || !child) return null
    const qty = link.qty!
    const nearby = shuffle([qty - 2, qty - 1, qty + 1, qty + 2, qty * 2, qty + 4].filter((n) => n >= 1 && n !== qty))
    const numbers = [qty, ...Array.from(new Set(nearby)).slice(0, 3)].sort((a, b) => a - b)
    return {
      id: `q:${link.id}`,
      kind: 'quantity',
      title: v.hideChild ? `How many of these go on ${v.parentName(parent)}?` : `How many go on ${v.parentName(parent)}?`,
      officeQuestion: v.hideChild ? `How many of ${codeOf(child)} go on ${codeOf(parent)}?` : `How many go on ${codeOf(parent)}?`,
      hideSubjectLabel: v.hideChild,
      hideParentLabel: v.hideParent,
      parent,
      subject: child,
      layout: 'numbers',
      options: numbers.map((n) => ({ key: String(n), label: String(n) })),
      correct: String(qty),
      explain: v.hideChild || v.hideParent
        ? `${qty} ${qty === 1 ? 'goes' : 'go'} on ${v.parentName(parent)}.`
        : `${codeOf(parent)} takes ${qty} × ${codeOf(child)}.`,
    }
  },
}

function views(data: QuizData, scope: string[], includeEmpty = false): RelationView[] {
  const set = new Set(scope)
  const parentTypes = new Set(data.relations.map((r) => r.parent_type_id))
  return data.relations
    .filter((r) => !parentTypes.has(r.child_type_id))
    .filter((r) => data.types.some((t) => t.id === r.parent_type_id) && data.types.some((t) => t.id === r.child_type_id))
    .map((r) => new RelationView(data, r, set))
    .filter((v) => includeEmpty || v.parents.length > 0)
}

function pickKind(): QuestionKind {
  const total = WEIGHTS.reduce((s, [, w]) => s + w, 0)
  let r = Math.random() * total
  for (const [kind, w] of WEIGHTS) {
    r -= w
    if (r <= 0) return kind
  }
  return WEIGHTS[0][0]
}

/** Makes a round of up to `count` different questions. Fewer (or none) when there is not enough data. */
export function buildRound(data: QuizData, opts: RoundOptions): Question[] {
  const vs = views(data, opts.scope)
  if (!vs.length) return []
  const out: Question[] = []
  const used = new Set<string>()
  let lastKind: QuestionKind | null = null
  for (let attempt = 0; attempt < opts.count * 40 && out.length < opts.count; attempt++) {
    let kind = pickKind()
    if (kind === lastKind && attempt % 2 === 0) kind = pickKind()
    const v = vs[Math.floor(Math.random() * vs.length)]
    const q = makers[kind](v)
    if (!q || used.has(q.id)) continue
    used.add(q.id)
    out.push(q)
    lastKind = kind
  }
  return out
}

export interface Readiness {
  parentLabel: string
  childLabel: string
  parents: Item[]
  children: number
  childrenWithPhoto: number
  /** Questions a round can have right now (capped at `most`). */
  possible: number
}

export function readiness(data: QuizData, scope: string[], most = 20): Readiness | null {
  const vs = views(data, [], true)
  const main = vs[0]
  if (!main) return null
  const distinct = (items: Item[]) => [...new Map(items.map((item) => [item.id, item])).values()]
  const children = distinct(views(data, scope).flatMap((v) => v.scopedChildren()))
  return {
    parentLabel: vs.every((v) => v.parentType.id === main.parentType.id) ? main.parentType.label_plural : 'Groups',
    childLabel: vs.every((v) => v.childType.id === main.childType.id) ? main.childType.label_plural : 'Parts',
    parents: distinct(vs.flatMap((v) => v.parents)).sort((a, b) => codeOf(a).localeCompare(codeOf(b))),
    children: children.length,
    childrenWithPhoto: children.filter((c) => c.photos.length > 0).length,
    possible: buildRound(data, { count: most, scope }).length,
  }
}

/** What gets saved for one answer when exams or reports are on. */
export function answerRecord(q: Question, picked: string | null) {
  const right = q.options.find((o) => o.key === q.correct)
  const chosen = picked === null ? undefined : q.options.find((o) => o.key === picked)
  // The program the question is about, and the part it is about.
  const parent = q.parent ?? (q.kind === 'which_parent' ? right?.item : undefined)
  const subject = q.subject ?? (q.kind === 'part_on_parent' ? right?.item : undefined)
  return {
    kind: q.kind,
    question: q.officeQuestion ?? q.statement ?? q.title,
    parent_id: parent?.id ?? null,
    subject_id: subject?.id ?? null,
    correct_id: right?.item?.id ?? null,
    picked_id: chosen?.item?.id ?? null,
    parent_label: parent ? codeOf(parent) : null,
    correct_label: right?.item ? codeOf(right.item) : right?.label ?? null,
    picked_label: chosen?.item ? codeOf(chosen.item) : chosen?.label ?? null,
    is_right: picked === q.correct,
  }
}
