import { useRef, useState } from 'react'
import { Sparkles, LoaderCircle, Check, Search, ChevronLeft, ChevronRight } from 'lucide-react'
import { stringValue, type Page, type Summary, type Field } from '../core/types'
import {
  canFill,
  hasValue,
  defaultFill,
  fillTasks,
  taskNames,
  fillLimit,
  checkOptions,
  type FillRequest,
  type FillPreview,
  type FillOptions,
} from '../core/autofill'
import { Btn, Modal, run, useApp, FieldLabel } from './common'

export function FillSettings({
  field,
  settings,
  change,
  optional = false,
}: {
  field: Field
  settings?: FillOptions
  change: (s?: FillOptions) => void
  optional?: boolean
}) {
  const options = fillTasks.filter((k) => (k === 'categorise') === (field.type !== 'text'))
  const task = settings?.task
  return (
    <>
      <FieldLabel label={optional ? 'Glimmer autofill' : 'Task'}>
        <select
          aria-label={optional ? 'Glimmer autofill' : 'Task'}
          value={task || ''}
          onChange={(e) =>
            change(e.target.value ? { task: e.target.value as FillOptions['task'] } : undefined)
          }
        >
          {optional && <option value="">No saved instruction</option>}
          {options.map((k) => (
            <option key={k} value={k}>
              {taskNames[k]}
            </option>
          ))}
        </select>
      </FieldLabel>
      {task && (
        <FieldLabel
          label={
            task === 'translate'
              ? 'Translate into'
              : task === 'custom'
                ? 'Instruction'
                : 'Extra guidance (optional)'
          }
        >
          {task === 'translate' ? (
            <input
              placeholder="For example, French"
              maxLength={80}
              value={settings?.instruction || ''}
              onChange={(e) => change({ task, instruction: e.target.value })}
            />
          ) : (
            <textarea
              rows={2}
              maxLength={1200}
              placeholder={
                task === 'custom'
                  ? 'Extract the agreed price in pounds.'
                  : task === 'categorise'
                    ? 'Which label best describes the main topic?'
                    : 'For example, focus on decisions and deadlines.'
              }
              value={settings?.instruction || ''}
              onChange={(e) => change({ task, instruction: e.target.value })}
            />
          )}
        </FieldLabel>
      )}
      {task && optional && (
        <small className="muted">
          Run from Database options or a row selection. Saving this choice won’t change any rows.
        </small>
      )}
    </>
  )
}

function ValueEditor({
  f,
  title,
  value,
  onChange,
}: {
  f: Field
  title: string
  value: string | string[] | null
  onChange: (v: string | string[]) => void
}) {
  const label = 'Suggestion for ' + title
  if (f.type === 'text')
    return (
      <textarea
        aria-label={label}
        maxLength={12000}
        rows={3}
        value={String(value ?? '')}
        onChange={(e) => onChange(e.target.value)}
      />
    )
  if (f.type === 'multi_select') {
    const set = new Set(Array.isArray(value) ? value : [])
    return (
      <div className="fill-options">
        {f.options!.map((opt) => (
          <label key={opt}>
            <input
              type="checkbox"
              checked={set.has(opt)}
              onChange={(e) => {
                e.target.checked ? set.add(opt) : set.delete(opt)
                onChange([...set])
              }}
            />
            {opt}
          </label>
        ))}
      </div>
    )
  }
  return (
    <select aria-label={label} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)}>
      <option value="">Choose an option</option>
      {f.options!.map((opt) => (
        <option key={opt}>{opt}</option>
      ))}
    </select>
  )
}
type Props = { db: Summary | Page; rows: Summary[]; property?: string; close: (saved?: boolean) => void }
export function AutofillDialog({ db, rows, property, close }: Props) {
  const { flush, refresh, toast } = useApp()
  const choices = db.db!.fields.filter(canFill)
  const [target, choose] = useState(
    () => property || choices.find((f) => f.autofill)?.name || choices[0]?.name || '',
  )
  const f = choices.find((f) => f.name === target)
  const [settings, configure] = useState<FillOptions | undefined>(() => f && (f.autofill || defaultFill(f)))
  const [replace, overwrite] = useState(false)
  const [picked, pick] = useState<string[]>(() =>
    rows
      .filter((r) => !r.locked && f && !hasValue(r.props[f.name]))
      .slice(0, fillLimit)
      .map((r) => r.id),
  )
  const [search, query] = useState('')
  const [part, go] = useState(0)
  const [failure, fail] = useState('')
  const [preview, show] = useState<FillPreview>()
  const [accepted, accept] = useState<string[]>([])
  const [busy, setBusy] = useState('')
  const work = useRef('')
  const pending = (s: string) => {
    work.current = s
    setBusy(s)
  }
  const cancel = () => {
    if (work.current === 'thinking') {
      void run('cancelAI')
      return
    }
    if (!work.current) close()
  }
  const eligible = rows.filter((r) => !r.locked && f && (replace || !hasValue(r.props[f.name])))
  const selected = eligible.filter((r) => picked.includes(r.id))
  const matched = eligible.filter((r) =>
    r.title.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  )
  const page = Math.max(0, Math.min(part, Math.ceil(matched.length / 40) - 1))
  const suggest = async () => {
    if (!f || work.current) return
    fail('')
    try {
      const validated = checkOptions(f, settings || defaultFill(f))
      pending('starting')
      await flush()
      const request: FillRequest = {
        database: db.id,
        property: f.name,
        expected_revision: db.rev,
        replace_existing: replace,
        rows: selected.map((r) => ({ id: r.id, expected_revision: r.rev })),
        settings: validated,
      }
      pending('thinking')
      const result = await run<FillPreview>('previewAutofill', request)
      show(result)
      accept(
        result.items
          .filter((i) => hasValue(i.value) && JSON.stringify(i.value) !== JSON.stringify(i.before))
          .map((i) => i.id),
      )
    } catch (e) {
      fail((e as Error).message)
    } finally {
      pending('')
    }
  }
  const updates =
    preview?.items.filter(
      (i) =>
        accepted.includes(i.id) && hasValue(i.value) && JSON.stringify(i.value) !== JSON.stringify(i.before),
    ) || []
  const save = async () => {
    if (!preview || !updates.length || work.current) return
    pending('saving')
    fail('')
    try {
      const { database, expected_revision, property, replace_existing } = preview
      const result = await run('applyAutofill', {
        database,
        expected_revision,
        property,
        replace_existing,
        edits: updates.map(({ id, expected_revision, value }) => ({ id, expected_revision, value })),
      })
      await refresh()
      close(true)
      toast('Updated ' + result.changed + ' ' + (result.changed === 1 ? 'cell' : 'cells'))
    } catch (e) {
      fail((e as Error).message)
    } finally {
      pending('')
    }
  }
  const chooseRows = (items: Summary[]) => pick(items.slice(0, fillLimit).map((r) => r.id))
  const sync = (field: Field) => {
    choose(field.name)
    configure(field.autofill || defaultFill(field))
    chooseRows(rows.filter((r) => !r.locked && (replace || !hasValue(r.props[field.name]))))
    go(0)
    fail('')
    query('')
  }
  return (
    <Modal
      title="Autofill with Glimmer"
      width={670}
      className="autofill"
      close={cancel}
      footer={
        <>
          {preview && (
            <Btn
              onClick={() => {
                show(undefined)
                fail('')
              }}
              disabled={!!busy}
              icon={ChevronLeft}
            >
              Back
            </Btn>
          )}
          <span className="spacer" />
          <Btn disabled={busy === 'saving' || busy === 'starting'} onClick={cancel}>
            {busy === 'thinking' ? 'Stop' : 'Cancel'}
          </Btn>
          {preview ? (
            <Btn className="primary" disabled={!updates.length || !!busy || !f} icon={Check} onClick={save}>
              Apply {updates.length} {updates.length === 1 ? 'change' : 'changes'}
            </Btn>
          ) : (
            <Btn
              className="primary"
              icon={busy ? LoaderCircle : Sparkles}
              disabled={!f || !selected.length || !!busy}
              onClick={suggest}
            >
              {busy ? 'Working locally…' : 'Preview suggestions'}
            </Btn>
          )}
        </>
      }
    >
      {failure && (
        <p role="alert" className="danger">
          {failure}
        </p>
      )}
      {!f ? (
        <p>
          Add a text, select, multi-select or status property first. For selections, add the available
          options.
        </p>
      ) : preview ? (
        <div className="fill-review">
          <div className="fill-intro">
            <Sparkles size={18} />
            <div>
              <strong>
                {f.name} · {taskNames[preview.settings.task]}
              </strong>
              <p>Check each suggestion against the original. Edit the value or untick a row to skip it.</p>
            </div>
          </div>
          {preview.rules.length > 0 && (
            <p role="status">Database rules may also change {preview.rules.join(', ')}.</p>
          )}
          {preview.items.map((item, i) => {
            const title = item.title || 'Untitled'
            const mark = (yes: boolean) =>
              accept((list) => (yes ? [...new Set([...list, item.id])] : list.filter((id) => id !== item.id)))
            return (
              <section key={item.id}>
                <label>
                  <input
                    type="checkbox"
                    disabled={!hasValue(item.value)}
                    checked={accepted.includes(item.id)}
                    onChange={(e) => mark(e.target.checked)}
                  />
                  <strong className="truncate">{title}</strong>
                  {item.truncated && <span className="muted">Excerpt only</span>}
                </label>
                {hasValue(item.before) && (
                  <div className="fill-before">Currently · {stringValue(item.before)}</div>
                )}
                {item.excerpt && (
                  <details>
                    <summary>See text used by Glimmer</summary>
                    <div className="fill-before">{item.excerpt}</div>
                  </details>
                )}
                {item.reason && <small className="muted">{item.reason}. You can enter a value here.</small>}
                <ValueEditor
                  f={f}
                  title={title}
                  value={item.value}
                  onChange={(value) => {
                    mark(hasValue(value))
                    show({
                      ...preview,
                      items: preview.items.map((v, j) => (i === j ? { ...v, value, reason: undefined } : v)),
                    })
                  }}
                />
              </section>
            )
          })}
        </div>
      ) : busy ? (
        <div role="status" className="fill-working">
          <LoaderCircle size={24} className="spin" />
          <strong>
            Reading {selected.length} {selected.length === 1 ? 'row' : 'rows'} on this Mac
          </strong>
          <span>No values have been changed.</span>
        </div>
      ) : (
        <>
          <div className="fill-intro">
            <Sparkles size={18} />
            <p>
              Glimmer reads the selected titles, page text and simple properties on this Mac. Long pages may
              be shortened. Review each result before saving.
            </p>
          </div>
          <FieldLabel label="Property to fill">
            <select value={f.name} onChange={(e) => sync(choices.find((v) => v.name === e.target.value)!)}>
              {choices.map((v) => (
                <option key={v.name} value={v.name}>
                  {v.name}
                </option>
              ))}
            </select>
          </FieldLabel>
          <FillSettings field={f} settings={settings} change={configure} />
          <label className="field-check">
            <input
              type="checkbox"
              checked={replace}
              onChange={(e) => {
                overwrite(e.target.checked)
                go(0)
                pick(
                  picked.filter(
                    (id) => e.target.checked || !hasValue(rows.find((r) => r.id === id)?.props[f.name]),
                  ),
                )
              }}
            />
            Include cells with existing values
          </label>
          <div className="fill-count">
            <strong>
              {selected.length} selected · up to {fillLimit}
            </strong>
            <span className="spacer" />
            <Btn onClick={() => chooseRows(matched)} disabled={!matched.length}>
              Select first {Math.min(matched.length, fillLimit)}
            </Btn>
            <Btn onClick={() => pick([])} disabled={!selected.length}>
              Clear
            </Btn>
          </div>
          <div className="fill-choices">
            <div>
              <Search size={15} />
              <input
                placeholder="Find rows by title"
                aria-label="Find rows by title"
                value={search}
                onChange={(e) => {
                  query(e.target.value)
                  go(0)
                }}
              />
              {matched.length > 40 && (
                <>
                  <span>
                    {page + 1} / {Math.ceil(matched.length / 40)}
                  </span>
                  <Btn
                    icon={ChevronLeft}
                    label="Previous rows"
                    disabled={!page}
                    onClick={() => go(page - 1)}
                  />
                  <Btn
                    icon={ChevronRight}
                    label="Next rows"
                    disabled={matched.length <= 40 * (page + 1)}
                    onClick={() => go(page + 1)}
                  />
                </>
              )}
            </div>
            <section key={page}>
              {!matched.length && (
                <p className="muted">
                  {search
                    ? 'No matching rows.'
                    : replace
                      ? 'No unlocked rows here.'
                      : 'No empty cells here. You can include existing values above.'}
                </p>
              )}
              {matched.slice(page * 40, page * 40 + 40).map((row) => (
                <label key={row.id}>
                  <input
                    type="checkbox"
                    aria-label={row.title || 'Untitled'}
                    checked={picked.includes(row.id)}
                    disabled={selected.length >= fillLimit && !picked.includes(row.id)}
                    onChange={(e) =>
                      pick(e.target.checked ? [...picked, row.id] : picked.filter((k) => k !== row.id))
                    }
                  />
                  <span className="truncate">{row.title || 'Untitled'}</span>
                  <span className="spacer" />
                  <span className="muted truncate">{stringValue(row.props[f.name]) || 'Empty'}</span>
                </label>
              ))}
            </section>
          </div>
        </>
      )}
    </Modal>
  )
}
