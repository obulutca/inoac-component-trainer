import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { errorText } from '../lib/data'
import { useStructure } from '../lib/structure'
import {
  addField,
  addRelation,
  addType,
  countItemsOfType,
  countLinksOf,
  deleteField,
  deleteRelation,
  deleteType,
  moveField,
  moveType,
  setRelationQty,
  updateField,
  updateType,
  type FieldInput,
  type TypeInput,
} from '../lib/structureEdit'
import type { EntityType, FieldDef, FieldKind, RelationType } from '../lib/types'
import { IconDown, IconEdit, IconPlus, IconTrash, IconUp, IconX } from './icons'
import { Button, Chip, Confirm, ErrorBox, Field, Modal, TextInput } from './ui'

const KIND_LABEL: Record<FieldKind, string> = {
  text: 'Text',
  number: 'Number',
  choice: 'Choice list',
  yesno: 'Yes / No',
}

type Dialog =
  | { kind: 'type'; type?: EntityType }
  | { kind: 'field'; type: EntityType; field?: FieldDef }
  | { kind: 'relation' }
  | { kind: 'deleteType'; type: EntityType }
  | { kind: 'deleteField'; type: EntityType; field: FieldDef }
  | { kind: 'deleteRelation'; relation: RelationType; links: number }
  | { kind: 'cannotDelete'; type: EntityType; count: number }

/** Settings > Structure: kinds of records, what is filled in for each, and which kind holds which. */
export function StructureEditor() {
  const s = useStructure()
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadCounts = useCallback(async () => {
    try {
      const pairs = await Promise.all(s.types.map(async (t) => [t.id, await countItemsOfType(t.id)] as const))
      setCounts(Object.fromEntries(pairs))
    } catch {
      setCounts({})
    }
  }, [s.types])

  useEffect(() => {
    void loadCounts()
  }, [loadCounts])

  /** Runs a change, then reloads the structure for the whole app. Returns false when it failed. */
  async function act(fn: () => Promise<void>): Promise<boolean> {
    setBusy(true)
    setError(null)
    try {
      await fn()
      return true
    } catch (e) {
      setError(errorText(e))
      return false
    } finally {
      await s.reload()
      setBusy(false)
    }
  }

  async function askDeleteType(type: EntityType) {
    setError(null)
    try {
      const count = await countItemsOfType(type.id)
      setDialog(count > 0 ? { kind: 'cannotDelete', type, count } : { kind: 'deleteType', type })
    } catch (e) {
      setError(errorText(e))
    }
  }

  async function askDeleteRelation(relation: RelationType) {
    setError(null)
    try {
      setDialog({ kind: 'deleteRelation', relation, links: await countLinksOf(relation.id) })
    } catch (e) {
      setError(errorText(e))
    }
  }

  const close = () => setDialog(null)
  const label = (id: string) => s.typeById(id)?.label_plural ?? '?'

  return (
    <section className="rounded-3xl bg-panel p-4 sm:p-5">
      <h2 className="text-xl font-extrabold">Structure</h2>
      <p className="mt-1 text-mute">
        What kinds of records exist, what is filled in for each, and which kind holds which. Changes apply right away for everyone.
      </p>
      {error && (
        <div className="mt-3">
          <ErrorBox>{error}</ErrorBox>
        </div>
      )}

      <div className="mt-4 flex flex-col gap-3">
        {s.types.map((t, ti) => {
          const fields = s.fieldsOf(t.id)
          const holds = s.childRelations(t.id)
          const heldBy = s.parentRelations(t.id)
          return (
            <div key={t.id} className="rounded-2xl bg-deep p-4">
              <div className="flex flex-wrap items-start gap-2">
                <div className="min-w-0 flex-1 basis-40">
                  <div className="text-lg font-extrabold [overflow-wrap:anywhere]">{t.label_plural}</div>
                  <div className="text-sm text-mute">
                    One is a {t.label.toLowerCase()}
                    {t.quiz_names === false && ' · Photos only in questions'}
                    {counts[t.id] !== undefined && ` · ${counts[t.id]} ${counts[t.id] === 1 ? 'record' : 'records'}`}
                  </div>
                </div>
                <div className="flex shrink-0 items-center">
                  <IconBtn label={`Move ${t.label_plural} up`} disabled={busy || ti === 0} onClick={() => void act(() => moveType(s.types, t.id, -1))}>
                    <IconUp size={18} />
                  </IconBtn>
                  <IconBtn
                    label={`Move ${t.label_plural} down`}
                    disabled={busy || ti === s.types.length - 1}
                    onClick={() => void act(() => moveType(s.types, t.id, 1))}
                  >
                    <IconDown size={18} />
                  </IconBtn>
                  <IconBtn label={`Edit ${t.label_plural}`} disabled={busy} onClick={() => setDialog({ kind: 'type', type: t })}>
                    <IconEdit size={18} />
                  </IconBtn>
                  <IconBtn label={`Delete ${t.label_plural}`} disabled={busy} onClick={() => void askDeleteType(t)}>
                    <IconTrash size={18} />
                  </IconBtn>
                </div>
              </div>

              <div className="mt-3 text-xs font-bold tracking-wide text-mute uppercase">Filled in for each {t.label.toLowerCase()}</div>
              <div className="mt-1.5 flex flex-col divide-y-2 divide-panel rounded-xl bg-panel/60">
                <FixedRow label="Name" note="Text · required, no two the same" />
                <FixedRow label={t.code_label} note="Code · optional, e.g. a part number" />
                {fields.map((f, fi) => (
                  <div key={f.id} className="flex flex-wrap items-center gap-2 py-1.5 pr-1 pl-3">
                    <div className="min-w-0 flex-1 basis-40">
                      <div className="font-bold [overflow-wrap:anywhere]">{f.label}</div>
                      <div className="text-sm text-mute [overflow-wrap:anywhere]">
                        {KIND_LABEL[f.kind]}
                        {f.kind === 'choice' && f.options.length > 0 && `: ${f.options.join(' / ')}`}
                        {f.required ? ' · required' : ' · optional'}
                        {(f.kind === 'choice' || f.kind === 'yesno') && !f.quizzable && ' · not used in practice'}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center">
                      <IconBtn label={`Move ${f.label} up`} disabled={busy || fi === 0} onClick={() => void act(() => moveField(fields, f.id, -1))}>
                        <IconUp size={18} />
                      </IconBtn>
                      <IconBtn
                        label={`Move ${f.label} down`}
                        disabled={busy || fi === fields.length - 1}
                        onClick={() => void act(() => moveField(fields, f.id, 1))}
                      >
                        <IconDown size={18} />
                      </IconBtn>
                      <IconBtn label={`Edit ${f.label}`} disabled={busy} onClick={() => setDialog({ kind: 'field', type: t, field: f })}>
                        <IconEdit size={18} />
                      </IconBtn>
                      <IconBtn label={`Delete ${f.label}`} disabled={busy} onClick={() => setDialog({ kind: 'deleteField', type: t, field: f })}>
                        <IconTrash size={18} />
                      </IconBtn>
                    </div>
                  </div>
                ))}
              </div>
              <Button variant="ghost" className="mt-1.5" disabled={busy} onClick={() => setDialog({ kind: 'field', type: t })}>
                <IconPlus size={18} /> Add field
              </Button>

              {(holds.length > 0 || heldBy.length > 0) && (
                <div className="mt-2 flex flex-col gap-1.5 border-t-2 border-panel pt-3 text-sm">
                  {holds.map((r) => (
                    <div key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span>
                        <span className="text-mute">Holds </span>
                        <b>{label(r.child_type_id)}</b>
                      </span>
                      <label className="flex cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          className="h-5 w-5 accent-[#1f6fd6]"
                          checked={r.has_qty}
                          disabled={busy}
                          onChange={(e) => void act(() => setRelationQty(r.id, e.target.checked))}
                        />
                        with quantity
                      </label>
                      <button
                        type="button"
                        onClick={() => void askDeleteRelation(r)}
                        disabled={busy}
                        aria-label={`Remove link ${t.label_plural} to ${label(r.child_type_id)}`}
                        className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-mute hover:bg-panel2 hover:text-white disabled:opacity-50"
                      >
                        <IconX size={16} />
                      </button>
                    </div>
                  ))}
                  {heldBy.map((r) => (
                    <div key={r.id}>
                      <span className="text-mute">Used on </span>
                      <b>{label(r.parent_type_id)}</b>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <Button disabled={busy} onClick={() => setDialog({ kind: 'type' })}>
          <IconPlus size={18} /> Add a kind of record
        </Button>
        <Button disabled={busy || s.types.length < 2} onClick={() => setDialog({ kind: 'relation' })}>
          <IconPlus size={18} /> Add a link between kinds
        </Button>
      </div>

      {dialog?.kind === 'type' && (
        <TypeDialog
          type={dialog.type}
          types={s.types}
          busy={busy}
          onClose={close}
          onSave={async (input) => {
            const ok = await act(() => (dialog.type ? updateType(dialog.type.id, input) : addType(input, s.types)))
            if (ok) close()
          }}
        />
      )}
      {dialog?.kind === 'field' && (
        <FieldDialog
          type={dialog.type}
          field={dialog.field}
          siblings={s.fieldsOf(dialog.type.id)}
          busy={busy}
          onClose={close}
          onSave={async (input) => {
            const ok = await act(() => (dialog.field ? updateField(dialog.field.id, input) : addField(dialog.type.id, input, s.fields)))
            if (ok) close()
          }}
        />
      )}
      {dialog?.kind === 'relation' && (
        <RelationDialog
          types={s.types}
          relations={s.relations}
          busy={busy}
          onClose={close}
          onSave={async (p, c, qty) => {
            const ok = await act(() => addRelation(p, c, qty))
            if (ok) close()
          }}
        />
      )}
      {dialog?.kind === 'cannotDelete' && (
        <Modal title={`${dialog.type.label_plural} cannot be deleted`} onClose={close}>
          <div className="flex flex-col gap-5">
            <p className="text-mute">
              There {dialog.count === 1 ? 'is' : 'are'} still {dialog.count} {dialog.count === 1 ? dialog.type.label.toLowerCase() : dialog.type.label_plural.toLowerCase()}.
              Delete {dialog.count === 1 ? 'it' : 'them'} first, or keep this kind and rename it.
            </p>
            <div className="flex justify-end">
              <Button onClick={close}>OK</Button>
            </div>
          </div>
        </Modal>
      )}
      {dialog?.kind === 'deleteType' && (
        <Confirm
          title={`Delete ${dialog.type.label_plural}?`}
          body={`Its fields and its links to other kinds are removed too. There are no ${dialog.type.label_plural.toLowerCase()} yet, so no records are lost.`}
          confirmLabel="Delete"
          busy={busy}
          onClose={close}
          onConfirm={async () => {
            await act(() => deleteType(dialog.type.id))
            close()
          }}
        />
      )}
      {dialog?.kind === 'deleteField' && (
        <Confirm
          title={`Delete ${dialog.field.label}?`}
          body={`It is no longer shown or asked for ${dialog.type.label_plural.toLowerCase()}. What was already filled in is not erased.`}
          confirmLabel="Delete field"
          busy={busy}
          onClose={close}
          onConfirm={async () => {
            await act(() => deleteField(dialog.field.id))
            close()
          }}
        />
      )}
      {dialog?.kind === 'deleteRelation' && (
        <Confirm
          title={`Remove ${label(dialog.relation.parent_type_id)} → ${label(dialog.relation.child_type_id)}?`}
          body={
            dialog.links > 0
              ? `${dialog.links} ${dialog.links === 1 ? 'link' : 'links'} between them ${dialog.links === 1 ? 'is' : 'are'} deleted too, with ${dialog.links === 1 ? 'its quantity' : 'their quantities'}. The records themselves stay. This cannot be undone.`
              : 'No records are linked this way yet, so nothing is lost.'
          }
          confirmLabel="Remove"
          busy={busy}
          onClose={close}
          onConfirm={async () => {
            await act(() => deleteRelation(dialog.relation.id))
            close()
          }}
        />
      )}
    </section>
  )
}

function IconBtn({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full text-mute hover:bg-panel2 hover:text-white disabled:cursor-default disabled:opacity-30 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  )
}

function FixedRow({ label, note }: { label: string; note: string }) {
  return (
    <div className="py-1.5 pr-3 pl-3">
      <div className="font-bold [overflow-wrap:anywhere]">{label}</div>
      <div className="text-sm text-mute">{note}</div>
    </div>
  )
}

function TypeDialog({
  type,
  types,
  busy,
  onClose,
  onSave,
}: {
  type?: EntityType
  types: EntityType[]
  busy: boolean
  onClose: () => void
  onSave: (input: TypeInput) => Promise<void>
}) {
  const [one, setOne] = useState(type?.label ?? '')
  const [many, setMany] = useState(type?.label_plural ?? '')
  const [code, setCode] = useState(type?.code_label ?? '')
  const [quizNames, setQuizNames] = useState(type?.quiz_names ?? true)
  const [touched, setTouched] = useState({ many: !!type, code: !!type })
  const [problem, setProblem] = useState<string | null>(null)

  function save() {
    const input = { label: one.trim(), label_plural: many.trim(), code_label: code.trim(), quiz_names: quizNames }
    if (!input.label || !input.label_plural || !input.code_label) return setProblem('Fill in all three.')
    const clash = types.find((t) => t.id !== type?.id && t.label_plural.toLowerCase() === input.label_plural.toLowerCase())
    if (clash) return setProblem(`There is already a kind called ${clash.label_plural}.`)
    void onSave(input)
  }

  return (
    <Modal title={type ? `Edit ${type.label_plural}` : 'Add a kind of record'} onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <Field label="One of them is called" htmlFor="type-one">
          <TextInput
            id="type-one"
            autoFocus
            value={one}
            placeholder="e.g. Fixture"
            onChange={(e) => {
              const v = e.target.value
              setOne(v)
              if (!touched.many) setMany(v.trim() ? `${v.trim()}s` : '')
              if (!touched.code) setCode(v.trim() ? `${v.trim()} code` : '')
            }}
          />
        </Field>
        <Field label="Several are called" htmlFor="type-many">
          <TextInput
            id="type-many"
            value={many}
            placeholder="e.g. Fixtures"
            onChange={(e) => {
              setMany(e.target.value)
              setTouched((t) => ({ ...t, many: true }))
            }}
          />
        </Field>
        <Field label="Name of its code" hint="(what people look up, e.g. Part number)" htmlFor="type-code">
          <TextInput
            id="type-code"
            value={code}
            placeholder="e.g. Fixture code"
            onChange={(e) => {
              setCode(e.target.value)
              setTouched((t) => ({ ...t, code: true }))
            }}
          />
        </Field>
        <fieldset className="grid gap-2">
          <legend className="mb-2 font-bold">Names in questions</legend>
          <div className="flex gap-2">
            <Chip selected={quizNames} onClick={() => setQuizNames(true)}>Show</Chip>
            <Chip selected={!quizNames} onClick={() => setQuizNames(false)}>Hide</Chip>
          </div>
          <p className="text-sm text-mute">Hide when names are only for the office, e.g. White Clip - 910B. Operators then see photos only.</p>
        </fieldset>
        {problem && <ErrorBox>{problem}</ErrorBox>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? 'Saving…' : type ? 'Save' : 'Add'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function FieldDialog({
  type,
  field,
  siblings,
  busy,
  onClose,
  onSave,
}: {
  type: EntityType
  field?: FieldDef
  siblings: FieldDef[]
  busy: boolean
  onClose: () => void
  onSave: (input: FieldInput) => Promise<void>
}) {
  const [name, setName] = useState(field?.label ?? '')
  const [kind, setKind] = useState<FieldKind>(field?.kind ?? 'choice')
  const [options, setOptions] = useState((field?.options ?? []).join('\n'))
  const [required, setRequired] = useState(field?.required ?? false)
  const [quizzable, setQuizzable] = useState(field?.quizzable ?? true)
  const [problem, setProblem] = useState<string | null>(null)

  const list = [...new Set(options.split(/\r?\n/).map((o) => o.trim()).filter(Boolean))]
  const removed = field?.kind === 'choice' && kind === 'choice' ? field.options.filter((o) => !list.includes(o)) : []

  function save() {
    const label = name.trim()
    if (!label) return setProblem('Give the field a name.')
    const reserved = ['name', type.code_label.toLowerCase()]
    if (reserved.includes(label.toLowerCase())) return setProblem(`Every ${type.label.toLowerCase()} already has ${label}.`)
    if (siblings.some((f) => f.id !== field?.id && f.label.toLowerCase() === label.toLowerCase()))
      return setProblem(`${type.label_plural} already have a field called ${label}.`)
    if (kind === 'choice' && list.length < 2) return setProblem('A choice list needs at least two choices, one per line.')
    void onSave({ label, kind, options: kind === 'choice' ? list : [], required, quizzable })
  }

  return (
    <Modal title={field ? `Edit ${field.label}` : `New field for ${type.label_plural.toLowerCase()}`} onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <Field label="Field name" htmlFor="field-name">
          <TextInput id="field-name" autoFocus value={name} placeholder="e.g. Color, Head size, Side" onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className="flex flex-col gap-1.5">
          <div className="text-sm font-bold">What goes in it</div>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(KIND_LABEL) as FieldKind[]).map((k) => (
              <Chip key={k} selected={kind === k} onClick={() => setKind(k)}>
                {KIND_LABEL[k]}
              </Chip>
            ))}
          </div>
          {field && kind !== field.kind && (
            <p className="text-sm text-sun-soft">What was already filled in stays as it is. Check a few records after changing this.</p>
          )}
        </div>
        {kind === 'choice' && (
          <Field label="Choices" hint="(one per line)" htmlFor="field-options">
            <textarea
              id="field-options"
              rows={5}
              value={options}
              placeholder={'Black\nGrey\nWhite'}
              onChange={(e) => setOptions(e.target.value)}
              className="w-full rounded-xl border-2 border-line bg-deep p-3 text-base text-white placeholder:text-mute/60 focus:border-azure focus:outline-none"
            />
            {removed.length > 0 && (
              <p className="text-sm text-sun-soft">
                Records that use {removed.join(', ')} keep it, but it is no longer offered. Renaming a choice does not change old records.
              </p>
            )}
          </Field>
        )}
        <label className="flex cursor-pointer gap-3">
          <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[#1f6fd6]" checked={required} onChange={(e) => setRequired(e.target.checked)} />
          <span>
            <span className="block font-bold">Must be filled in</span>
            <span className="block text-sm text-mute">Asked when someone adds or edits a {type.label.toLowerCase()}.</span>
          </span>
        </label>
        {(kind === 'choice' || kind === 'yesno') && (
          <label className="flex cursor-pointer gap-3">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[#1f6fd6]" checked={quizzable} onChange={(e) => setQuizzable(e.target.checked)} />
            <span>
              <span className="block font-bold">Use in practice</span>
              <span className="block text-sm text-mute">
                {type.label_plural} with the same answer here are picked first as wrong answers, so questions are harder to guess.
              </span>
            </span>
          </label>
        )}
        {problem && <ErrorBox>{problem}</ErrorBox>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? 'Saving…' : field ? 'Save' : 'Add field'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function RelationDialog({
  types,
  relations,
  busy,
  onClose,
  onSave,
}: {
  types: EntityType[]
  relations: RelationType[]
  busy: boolean
  onClose: () => void
  onSave: (parentId: string, childId: string, hasQty: boolean) => Promise<void>
}) {
  const [parent, setParent] = useState<string | null>(null)
  const [child, setChild] = useState<string | null>(null)
  const [qty, setQty] = useState(true)
  const [problem, setProblem] = useState<string | null>(null)
  const name = (id: string | null) => types.find((t) => t.id === id)?.label_plural ?? ''

  function save() {
    if (!parent || !child) return setProblem('Pick both.')
    if (parent === child) return setProblem('Pick two different kinds.')
    if (relations.some((r) => r.parent_type_id === parent && r.child_type_id === child))
      return setProblem(`${name(parent)} already hold ${name(child).toLowerCase()}.`)
    void onSave(parent, child, qty)
  }

  return (
    <Modal title="Add a link between kinds" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <div className="text-sm font-bold">This kind…</div>
          <div className="flex flex-wrap gap-2">
            {types.map((t) => (
              <Chip key={t.id} selected={parent === t.id} onClick={() => setParent(t.id)}>
                {t.label_plural}
              </Chip>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <div className="text-sm font-bold">…holds this kind</div>
          <div className="flex flex-wrap gap-2">
            {types
              .filter((t) => t.id !== parent)
              .map((t) => (
                <Chip key={t.id} selected={child === t.id} onClick={() => setChild(t.id)}>
                  {t.label_plural}
                </Chip>
              ))}
          </div>
        </div>
        <label className="flex cursor-pointer gap-3">
          <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[#1f6fd6]" checked={qty} onChange={(e) => setQty(e.target.checked)} />
          <span>
            <span className="block font-bold">With quantity</span>
            <span className="block text-sm text-mute">How many of each, e.g. 6 clips on one program.</span>
          </span>
        </label>
        {parent && child && parent !== child && (
          <p className="rounded-xl bg-deep px-3 py-2 text-sm">
            Each {types.find((t) => t.id === parent)?.label.toLowerCase()} can list its {name(child).toLowerCase()}
            {qty ? ' with how many' : ''}. Practice asks about it too.
          </p>
        )}
        {problem && <ErrorBox>{problem}</ErrorBox>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={busy} onClick={save}>
            {busy ? 'Saving…' : 'Add link'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
