import { useState } from 'react'
import { ArrowDown, ArrowUp, Check, CheckCircle2, EyeOff, Plus, Send } from 'lucide-react'
import {
  type Database,
  computedTypes,
  type Field,
  type FormQuestion,
  type FormOptions,
  type Page,
  type Value,
  type Values,
  type View,
  stringValue,
} from '../core/types'
import { formFields, optionsFor, questionsFor, responseData, verifyForm } from '../core/forms'
import { Btn, FieldLabel, run, useApp } from './common'
import { Property, FieldIcon } from './Properties'
import type { ViewProps } from './Views'

export function formIssue(db: Database, view: View) {
  try {
    verifyForm(db, view)
    return ''
  } catch (e) {
    return (e as Error).message
  }
}
const presentAsList = (f: Field) => f.type !== 'checkbox' && optionsFor(f).length > 0
export function FormSettings({
  config,
  view,
  update,
}: {
  config: Database
  view: View
  update: (v: Partial<View>) => void
}) {
  const form = view.form || {}
  const fields = formFields(config, view)
  const order = fields.map((f) => f.name)
  const hidden = config.fields.filter((f) => !computedTypes.includes(f.type) && !order.includes(f.name))
  const modify = (patch: Partial<FormOptions>) => update({ form: { ...form, ...patch } })
  const shift = (i: number, j: number) => {
    const next = [...order]
    next.splice(j, 0, ...next.splice(i, 1))
    update({ visible: next })
  }
  const issue = formIssue(config, view)
  function question(field: string, f?: Field, i = -1) {
    const q = form.questions?.find((q) => q.field === field) ?? { field }
    const change = (patch: Partial<FormQuestion>) =>
      modify({
        questions: [...(form.questions || []).filter((item) => item.field !== field), { ...q, ...patch }],
      })
    const choices = fields.slice(0, Math.max(0, i)).filter((x) => optionsFor(x).length)
    const parent = choices.find((x) => x.name === q.when?.field)
    const mandatory = !f || view.required?.includes(field)
    const required = view.required ?? []
    return (
      <div key={field} className="form-config">
        <div className="question-tools">
          {f ? <FieldIcon f={f} /> : <Check size={15} />}
          <b className="truncate">{field}</b>
          <span className="spacer" />
          {f ? (
            <>
              <label>
                <input
                  type="checkbox"
                  aria-label={'Require ' + field}
                  checked={!!mandatory}
                  onChange={(e) =>
                    update({
                      required: e.target.checked ? [...required, field] : required.filter((k) => k !== field),
                    })
                  }
                />{' '}
                Required
              </label>
              <Btn
                icon={ArrowUp}
                label={'Move ' + field + ' up'}
                disabled={!i}
                onClick={() => shift(i, i - 1)}
              />
              <Btn
                icon={ArrowDown}
                label={'Move ' + field + ' down'}
                disabled={i === fields.length - 1}
                onClick={() => shift(i, i + 1)}
              />
              <Btn
                icon={EyeOff}
                label={'Hide ' + field}
                onClick={() =>
                  update({
                    visible: order.filter((k) => k !== field),
                    required: required.filter((k) => k !== field),
                  })
                }
              />
            </>
          ) : (
            <small>Title · required</small>
          )}
        </div>
        <input
          aria-label={'Label for ' + field}
          value={q.label ?? ''}
          placeholder={field}
          onChange={(e) => change({ label: e.target.value })}
        />
        <details>
          <summary>
            {q.when ? 'Show when ' + q.when.field + ' is ' + q.when.is : 'Help text and options'}
          </summary>
          <FieldLabel label="Help text">
            <input
              aria-label={'Help for ' + field}
              value={q.help ?? ''}
              placeholder="Optional guidance"
              onChange={(e) => change({ help: e.target.value })}
            />
          </FieldLabel>
          {f && (f.type === 'text' || presentAsList(f)) && (
            <label className="field-check">
              <input
                type="checkbox"
                checked={q.presentation === (f.type === 'text' ? 'long' : 'list')}
                onChange={(e) =>
                  change({
                    presentation: e.target.checked ? (f.type === 'text' ? 'long' : 'list') : 'default',
                  })
                }
              />
              {f.type === 'text' ? 'Long answer' : 'Show choices as a list'}
            </label>
          )}
          {(choices.length > 0 || q.when) && (
            <div className="question-when">
              <label>Show when</label>
              <select
                aria-label={'Show ' + field + ' when'}
                value={q.when?.field || ''}
                onChange={(e) => {
                  const picked = choices.find((x) => x.name === e.target.value)
                  change({ when: picked ? { field: picked.name, is: optionsFor(picked)[0] } : undefined })
                }}
              >
                <option value="">Always</option>
                {q.when && !parent && <option value={q.when.field}>Choose an earlier field</option>}
                {choices.map((x) => (
                  <option key={x.name}>{x.name}</option>
                ))}
              </select>
              {parent && (
                <>
                  <span>is</span>
                  <select
                    value={q.when?.is || ''}
                    aria-label={'Show ' + field + ' for answer'}
                    onChange={(e) => change({ when: { field: parent.name, is: e.target.value } })}
                  >
                    {!optionsFor(parent).includes(q.when?.is || '') && (
                      <option value={q.when?.is}>Choose a value</option>
                    )}
                    {optionsFor(parent).map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </>
              )}
            </div>
          )}
        </details>
      </div>
    )
  }
  return (
    <section className="form-designer">
      <h3>Form details</h3>
      <FieldLabel label="Form heading">
        <input
          value={form.heading ?? ''}
          placeholder="Use the view name"
          onChange={(e) => modify({ heading: e.target.value })}
        />
      </FieldLabel>
      <FieldLabel label="Description">
        <textarea
          value={form.description ?? ''}
          rows={2}
          onChange={(e) => modify({ description: e.target.value })}
        />
      </FieldLabel>
      <h3>Questions</h3>
      <p>
        Labels only change this form. Use a choice or checkbox above a question to control when it appears.
      </p>
      {question(config.title)}
      {fields.map((f, i) => question(f.name, f, i))}
      {hidden.length > 0 && (
        <div className="more-questions">
          <small>Add question</small>
          {hidden.map((f) => (
            <Btn size={14} icon={Plus} key={f.name} onClick={() => update({ visible: [...order, f.name] })}>
              {f.name}
            </Btn>
          ))}
        </div>
      )}
      {issue && (
        <p role="alert" className="danger">
          {issue}
        </p>
      )}
      <h3>After submission</h3>
      <FieldLabel label="Submit button">
        <input
          placeholder="Submit"
          value={form.button ?? ''}
          onChange={(e) => modify({ button: e.target.value })}
        />
      </FieldLabel>
      <FieldLabel label="Confirmation message">
        <textarea
          placeholder="Response saved"
          value={form.confirmation ?? ''}
          rows={2}
          onChange={(e) => modify({ confirmation: e.target.value })}
        />
      </FieldLabel>
    </section>
  )
}
function Answer({
  question: q,
  value,
  change,
}: {
  question: ReturnType<typeof questionsFor>['questions'][number]
  value: Value
  change: (v: Value) => void
}) {
  const f = q.property
  const val = stringValue(value)
  const multi = f.type === 'multi_select'
  const selected = Array.isArray(value) ? value : val ? [val] : []
  const toggle = (o: string) =>
    change(multi ? (selected.includes(o) ? selected.filter((k) => k !== o) : [...selected, o]) : o)
  if (q.presentation === 'long' && f.type === 'text')
    return <textarea rows={4} aria-label={q.label} value={val} onChange={(e) => change(e.target.value)} />
  if (presentAsList(f)) {
    if (q.presentation === 'list' || multi)
      return (
        <div className="answer-list" role="group" aria-label={q.label}>
          {optionsFor(f).map((o) => (
            <label key={o} className="field-check">
              <input
                type={multi ? 'checkbox' : 'radio'}
                checked={selected.includes(o)}
                onChange={() => toggle(o)}
              />
              {o}
            </label>
          ))}
          {!multi && !q.required && val && <Btn onClick={() => change(null)}>Clear answer</Btn>}
        </div>
      )
    return (
      <select value={val} aria-label={q.label} onChange={(e) => change(e.target.value || null)}>
        <option value="">Choose an answer</option>
        {optionsFor(f).map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    )
  }
  if (['text', 'number', 'email', 'url', 'phone'].includes(f.type)) {
    return (
      <input
        aria-label={q.label}
        type={f.type === 'number' ? 'number' : f.type === 'email' ? 'email' : 'text'}
        step={f.type === 'number' ? 'any' : undefined}
        value={val}
        onChange={(e) => change(e.target.value)}
      />
    )
  }
  return (
    <div className="prop-value">
      <Property f={f} v={value} change={change} />
    </div>
  )
}
export function FormView({ db, view }: ViewProps) {
  const [title, set] = useState(''),
    [props, edit] = useState<Values>({}),
    [error, fail] = useState(''),
    [busy, working] = useState(false)
  const [saved, keep] = useState('')
  const { flush, refresh, toast, nav } = useApp()
  const meta = view.form
  const schema = db.db!
  const form = questionsFor(schema, view, props)
  const fields = form.questions.filter((q) => q.visible)
  const missing = fields.some(
    (q) =>
      q.required && (q.type === 'checkbox' ? props[q.field] !== true : !stringValue(props[q.field]).trim()),
  )
  const submit = async () => {
    if (busy || db.locked) return
    working(true)
    fail('')
    try {
      await flush()
      const data = responseData(schema, view, title, props)
      const item = await run<Page>('submitForm', { id: db.id, view: view.id, rev: db.rev, ...data })
      keep(item.id)
      set('')
      edit({})
      toast('Response added to ' + db.title)
      await refresh()
    } catch (e) {
      fail((e as Error).message)
    } finally {
      working(false)
    }
  }
  if (saved)
    return (
      <div className="form-view form-sent">
        <CheckCircle2 size={28} />
        <h2>{meta?.confirmation?.trim() || 'Response saved'}</h2>
        <div className="row-actions">
          <Btn className="border" onClick={() => nav(saved)}>
            Open response
          </Btn>
          <Btn className="primary" onClick={() => keep('')}>
            Submit another
          </Btn>
        </div>
      </div>
    )
  return (
    <section className="form-view">
      <h2>{meta?.heading?.trim() || (view.name === 'Form' ? db.title : view.name)}</h2>
      {meta?.description && <p>{meta.description}</p>}
      <FieldLabel label={form.title.label + ' *'}>
        {form.title.help && <small>{form.title.help}</small>}
        <input value={title} placeholder="Your answer" onChange={(e) => set(e.target.value)} />
      </FieldLabel>
      {fields.map((q) => (
        <div key={q.field} className="form-field">
          <span>
            {q.label}
            {q.required ? ' *' : ''}
          </span>
          {q.help && <small>{q.help}</small>}
          <Answer
            question={q}
            value={props[q.field] ?? null}
            change={(v) => {
              const next = { ...props, [q.field]: v }
              for (const item of questionsFor(schema, view, next).questions)
                if (!item.visible) delete next[item.field]
              edit(next)
              fail('')
            }}
          />
        </div>
      ))}
      {error && (
        <p className="danger" role="alert">
          {error}
        </p>
      )}
      <Btn
        className="primary"
        icon={Send}
        disabled={db.locked || !title.trim() || missing || busy}
        onClick={submit}
      >
        {meta?.button?.trim() || 'Submit'}
      </Btn>
      <small className="form-target">Saves to {db.title || 'this database'} on this Mac</small>
    </section>
  )
}
