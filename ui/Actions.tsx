import { useState } from 'react'
import { Plus, X, ArrowUp, ArrowDown, Play } from 'lucide-react'
import { type Page, type Summary, type Field, computedTypes, stringValue } from '../core/types'
import type { ButtonStep, runButton } from '../core/actions'
import { Btn, Modal, FieldLabel, useApp, run } from './common'
const labels: Record<ButtonStep['type'], string> = {
  set: 'Edit this row',
  child: 'Create a subpage',
  add: 'Create a record',
  edit: 'Edit rows in a view',
  comment: 'Add a comment',
  append: 'Insert blocks',
  open: 'Open a page',
}
type Review = Extract<ReturnType<typeof runButton>, { token: string }>
export function ActionButton({
  field,
  row,
  locked,
  blockId,
}: {
  blockId?: string
  field: Field
  row: Summary | Page
  locked: boolean
}) {
  const { flush, toast, reload, refresh, doc, nav } = useApp()
  const [plan, preview] = useState<Review>()
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const press = async (confirm?: string) => {
    wait(true)
    fail('')
    try {
      await flush()
      const rev = blockId && !confirm ? (await run('get', { id: row.id })).rev : row.rev
      const result = await run('runButton', { id: row.id, rev, property: field.name, confirm, blockId })
      if (!confirm) {
        preview(result)
        return
      }
      preview(undefined)
      if (doc?.id === row.id) await reload()
      else await refresh()
      if (result.open) await nav(result.open)
      toast('Button completed · ' + result.changed + ' edited · ' + result.added.length + ' created')
    } catch (e) {
      if (plan) fail((e as Error).message)
      else toast((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <Btn
        className="border"
        disabled={locked || busy || !!row.template}
        icon={Play}
        size={12}
        onClick={() => press()}
      >
        {field.name}
      </Btn>
      {plan && (
        <Modal
          title={field.name}
          close={() => preview(undefined)}
          className="button-plan"
          footer={
            <>
              <Btn onClick={() => preview(undefined)}>Cancel</Btn>
              {error ? (
                <Btn onClick={() => press()}>Refresh preview</Btn>
              ) : (
                <Btn className="primary" disabled={busy} onClick={() => press(plan.token)}>
                  Run button
                </Btn>
              )}
            </>
          }
        >
          <p>{plan.confirmation || 'Check these actions before continuing.'}</p>
          {error && <p className="danger">{error}</p>}
          {plan.rows.map((c) => (
            <div className="action-card" key={c.id}>
              <strong>{c.title || 'Untitled'}</strong>
              {Object.entries(c.props).map(([k, v]) => (
                <div key={k}>
                  {k} → {stringValue(v) || 'Empty'}
                </div>
              ))}
              {c.append.map((s, i) => (
                <div key={i}>Insert · {s}</div>
              ))}
            </div>
          ))}
          {plan.additions.map((c, i) => (
            <div className="action-card" key={i}>
              <strong>New record in {c.databaseTitle}</strong>
              <div>{c.title}</div>
              {c.markdown}
              <div>
                {Object.entries(c.props)
                  .map(([k, v]) => k + ' → ' + stringValue(v))
                  .join(' · ')}
              </div>
              {c.open && 'Open after creating'}
            </div>
          ))}
          {plan.comments.map((c, i) => (
            <div key={i} className="action-card">
              Comment · {c}
            </div>
          ))}
          {plan.openId && <p>Open page after saving</p>}
          <small>Existing rules and two-way relations still apply.</small>
        </Modal>
      )}
    </>
  )
}
export function StepEditor({
  field,
  owner,
  change,
}: {
  field: Field
  owner: Page | Summary
  change: (f: Partial<Field>) => void
}) {
  const { pages } = useApp()
  const steps = field.steps || []
  const patch = (i: number, d: Partial<ButtonStep>, reset = false) =>
    change({ steps: steps.map((s, j) => (i === j ? ({ ...(reset ? {} : s), ...d } as ButtonStep) : s)) })
  const move = (i: number, to: number) => {
    const next = steps.slice()
    next.splice(to, 0, ...next.splice(i, 1))
    change({ steps: next })
  }
  return (
    <>
      <FieldLabel label="Confirmation message">
        <input
          value={field.confirmation || ''}
          onChange={(e) => change({ confirmation: e.target.value })}
          placeholder="Review changes to {{title}}"
        />
      </FieldLabel>
      <p className="muted">
        Use {'{{title}}, {{today}}, {{tomorrow}}, {{me}}, {{url}}'} or a property name in double braces. All
        values use the original row.
      </p>
      {steps.map((s, i) => {
        const dest = s.database ? pages.find((p) => p.id === s.database) : owner
        const fields =
          dest?.db?.fields.filter((f) => !computedTypes.includes(f.type) && f.type !== 'files') || []
        const options = fields.find((f) => f.name === s.field)?.options
        return (
          <div className="action-card" key={i}>
            <div className="row-actions">
              <select
                value={s.type}
                aria-label="Action"
                onChange={(e) => patch(i, { type: e.target.value as ButtonStep['type'] }, true)}
              >
                {Object.entries(labels)
                  .filter(([k]) => owner.db || k !== 'set')
                  .map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
              </select>
              <span className="spacer" />
              <Btn icon={ArrowUp} disabled={!i} label="Earlier" onClick={() => move(i, i - 1)} />
              <Btn
                icon={ArrowDown}
                disabled={i === steps.length - 1}
                label="Later"
                onClick={() => move(i, i + 1)}
              />
              <Btn
                icon={X}
                label="Remove action"
                onClick={() => change({ steps: steps.filter((_, j) => j !== i) })}
              />
            </div>
            {['add', 'edit'].includes(s.type) && (
              <FieldLabel label="Target database">
                <select
                  value={s.database || ''}
                  onChange={(e) =>
                    patch(i, { database: e.target.value || undefined, view: undefined, field: undefined })
                  }
                >
                  <option value="">{owner.db ? 'This database' : 'Choose database…'}</option>
                  {pages
                    .filter((p) => p.db && p.id !== owner.id)
                    .map((p) => (
                      <option value={p.id} key={p.id}>
                        {p.title}
                      </option>
                    ))}
                </select>
              </FieldLabel>
            )}
            {s.type === 'edit' && (
              <FieldLabel label="Rows in this saved view">
                <select value={s.view || ''} onChange={(e) => patch(i, { view: e.target.value })}>
                  <option value="">Choose a view…</option>
                  {dest?.db?.views
                    .filter((v) => !['dashboard', 'form', 'combined'].includes(v.type))
                    .map((v) => (
                      <option value={v.id} key={v.id}>
                        {v.name}
                      </option>
                    ))}
                </select>
              </FieldLabel>
            )}
            {s.type === 'open' && (
              <FieldLabel label="Page">
                <select value={s.page || ''} onChange={(e) => patch(i, { page: e.target.value })}>
                  <option value="">This row</option>
                  {pages
                    .filter((p) => !p.template)
                    .map((p) => (
                      <option value={p.id} key={p.id}>
                        {p.title || 'Untitled'}
                      </option>
                    ))}
                </select>
              </FieldLabel>
            )}
            {(s.type === 'add' || s.type === 'child') && (
              <>
                <FieldLabel label="New record title">
                  <input value={s.title || ''} onChange={(e) => patch(i, { title: e.target.value })} />
                </FieldLabel>
                <label className="field-check">
                  <input
                    type="checkbox"
                    checked={!!s.open}
                    onChange={(e) => patch(i, { open: e.target.checked })}
                  />
                  Open new record
                </label>
              </>
            )}
            {['add', 'set', 'edit'].includes(s.type) && (
              <>
                <FieldLabel label="Property to change">
                  <select
                    aria-label="Property to change"
                    value={s.field || ''}
                    onChange={(e) => patch(i, { field: e.target.value })}
                  >
                    <option value="">{s.type === 'add' ? 'No property' : 'Choose…'}</option>
                    {fields.map((f) => (
                      <option key={f.name}>{f.name}</option>
                    ))}
                  </select>
                </FieldLabel>
                {s.field && (
                  <>
                    <label className="field-check">
                      <input
                        type="checkbox"
                        checked={!!s.expression}
                        onChange={(e) => patch(i, { expression: e.target.checked })}
                      />
                      Calculate using a formula
                    </label>
                    <FieldLabel label={s.expression ? 'Formula' : 'Value'}>
                      <input
                        list={'button-options-' + i}
                        value={s.value || ''}
                        onChange={(e) => patch(i, { value: e.target.value })}
                      />
                    </FieldLabel>
                    {options && (
                      <datalist id={'button-options-' + i}>
                        {options.map((k) => (
                          <option value={k} key={k} />
                        ))}
                      </datalist>
                    )}
                  </>
                )}
              </>
            )}
            {['add', 'child', 'append', 'comment'].includes(s.type) && (
              <FieldLabel label={s.type === 'comment' ? 'Comment' : 'Blocks in Markdown'}>
                <textarea
                  rows={3}
                  value={s.text || ''}
                  onChange={(e) => patch(i, { text: e.target.value })}
                />
              </FieldLabel>
            )}
          </div>
        )
      })}
      <Btn
        icon={Plus}
        disabled={steps.length >= 30}
        onClick={() => change({ steps: [...steps, { type: owner.db ? 'set' : 'append' }] })}
      >
        Add action
      </Btn>
    </>
  )
}
export function PageAction({
  id,
  recipe,
  save,
}: {
  id: string
  recipe: string
  save: (value: string, label: string) => void
}) {
  const { doc } = useApp()
  const [draft, edit] = useState<Field>()
  let config: Field = { type: 'button', name: '' }
  try {
    const saved = JSON.parse(recipe)
    if (typeof saved.name === 'string' && Array.isArray(saved.steps))
      config = { name: saved.name, confirmation: saved.confirmation, type: 'button', steps: saved.steps }
  } catch {}
  if (!doc) return null
  const ready = !!config.name && !!config.steps?.length
  return (
    <div contentEditable={false} className="row-actions" onMouseDown={(e) => e.stopPropagation()}>
      {ready && <ActionButton row={doc} blockId={id} field={config} locked={doc.locked} />}
      {!doc.locked && (
        <Btn className="border" onClick={() => edit(config)}>
          {ready ? 'Edit button' : 'Set up button'}
        </Btn>
      )}
      {draft && (
        <Modal
          title="Page action"
          close={() => edit(undefined)}
          footer={
            <>
              <Btn onClick={() => edit(undefined)}>Cancel</Btn>
              <Btn
                className="primary"
                disabled={
                  !draft.name.trim() ||
                  !draft.steps?.length ||
                  draft.steps.some(
                    (s) =>
                      (s.type === 'add' && !s.database) ||
                      (s.type === 'edit' && (!s.database || !s.view || !s.field)),
                  )
                }
                onClick={() => {
                  const name = draft.name.trim()
                  save(JSON.stringify({ ...draft, name }), name)
                  edit(undefined)
                }}
              >
                Save button
              </Btn>
            </>
          }
        >
          <FieldLabel label="Button label">
            <input value={draft.name} onChange={(e) => edit({ ...draft, name: e.target.value })} />
          </FieldLabel>
          <StepEditor owner={doc} field={draft} change={(patch) => edit({ ...draft, ...patch })} />
        </Modal>
      )}
    </div>
  )
}
