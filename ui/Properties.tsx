import { ActionButton, StepEditor } from './Actions'
import { RecordFields } from './RecordLayout'
import { FillSettings } from './Autofill'
import { fillTypes, checkOptions } from '../core/autofill'
import { FormulaPreview } from './FormulaPreview'
import { RichResult } from './RichResult'
import { parseFormula } from '../core/formula'
import { useRef, useState } from 'react'
import {
  ArrowUpRight,
  Calendar,
  CheckSquare,
  ChevronDown,
  CircleDot,
  Clock,
  FunctionSquare,
  Hash,
  Link,
  Link2,
  List,
  Mail,
  MousePointer2,
  Paperclip,
  Phone,
  Plus,
  Search,
  Text,
  User,
  X,
} from 'lucide-react'
import {
  rollups,
  computedTypes,
  fieldTypes,
  formatNumber,
  isLink,
  isLocalFile,
  stringValue,
  titleCase,
  type Field,
  type FieldType,
  type Page,
  type Summary,
  type Value,
  type Values,
} from '../core/types'
import { DateField } from './DateField'
import { calculator } from '../core/compute'
import { Btn, FieldLabel, Input, Modal, Pop, Row, Tag, run, upload, useApp, when, type Icon } from './common'
export const fieldIcons: Record<FieldType, Icon> = {
  text: Text,
  select: ChevronDown,
  multi_select: List,
  status: CircleDot,
  number: Hash,
  date: Calendar,
  checkbox: CheckSquare,
  person: User,
  url: Link,
  email: Mail,
  phone: Phone,
  files: Paperclip,
  formula: FunctionSquare,
  rollup: Search,
  relation: ArrowUpRight,
  created_time: Clock,
  last_edited_time: Clock,
  created_by: User,
  last_edited_by: User,
  id: Hash,
  button: MousePointer2,
}
export function FieldIcon({ f }: { f: Field }) {
  const I = fieldIcons[f.type] ?? Text
  return <I size={15} strokeWidth={1.75} />
}
import { projectFields } from '../core/projects'
export function Property({
  f,
  v,
  change,
  locked = false,
  button,
  rich,
  p,
}: {
  f: Field
  v: Value
  change: (v: Value) => void
  locked?: boolean
  rich?: import('../core/formula').Fragment[]
  button?: (set: Values) => void
  p?: Page | Summary
}) {
  const { pages, byId, nav, act } = useApp()
  const [q, set] = useState(''),
    file = useRef<HTMLInputElement>(null)
  const [editing, edit] = useState(false)
  const s = stringValue(v),
    disabled = locked || computedTypes.includes(f.type)
  const items = Array.isArray(v) ? v : s ? [s] : []
  const placeholder = <span className="placeholder">Empty</span>
  if (f.type === 'checkbox')
    return (
      <input
        aria-label={f.name}
        type="checkbox"
        checked={v === true}
        disabled={locked}
        onChange={(e) => change(e.target.checked)}
      />
    )
  if (f.type === 'button' && p && (f.steps?.length || f.confirmation))
    return <ActionButton field={f} row={p} locked={locked} />
  if (f.type === 'button')
    return (
      <Btn className="border" disabled={locked || !button} onClick={() => button?.(f.set ?? {})}>
        {f.name}
      </Btn>
    )
  if (f.type === 'formula' && rich?.length) return <RichResult parts={rich} />
  if (computedTypes.includes(f.type))
    return (
      <span className={'cell-read ' + (s.startsWith('#Error') ? 'danger' : '')} title={s}>
        {f.type.endsWith('_time')
          ? when(s, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
          : s || placeholder}
      </span>
    )
  if (f.type === 'date')
    return <DateField single={p?.kind === 'event'} name={f.name} value={s} change={change} locked={locked} />
  if (f.type === 'files')
    return (
      <div className="cell-wrap">
        {items.map((link) => (
          <span key={link} className="inline-attachment">
            <button onClick={() => (isLocalFile(link) ? run('download', { link }) : act('external', link))}>
              <Paperclip size={13} />
              {decodeSafe(link.split('/').at(-1) ?? 'File')}
            </button>
            {!locked && (
              <Btn
                label="Detach"
                icon={X}
                size={12}
                onClick={() => change(items.filter((n) => n !== link))}
              />
            )}
          </span>
        ))}
        {!locked && (
          <>
            <input
              hidden
              type="file"
              multiple
              ref={file}
              onChange={async (e) => {
                const selected = Array.from(e.target.files ?? [])
                change([...items, ...(await Promise.all(selected.map(upload)))])
                e.target.value = ''
              }}
            />
            <Btn icon={Plus} label="Attach files" size={14} onClick={() => file.current?.click()} />
          </>
        )}
      </div>
    )
  const source = p?.parent && byId.get(p.parent)
  const onlyOne = source && projectFields(source).parent?.name === f.name
  if (f.type === 'relation')
    return (
      <div className="cell-wrap">
        {items.map((id) => (
          <span key={id} className="inline-attachment">
            <button onClick={() => nav(id)}>
              <ArrowUpRight size={13} />
              {byId.get(id)?.title || 'Missing page'}
            </button>
            {!locked && (
              <Btn
                label="Remove relation"
                icon={X}
                size={11}
                onClick={() => change(items.filter((n) => n !== id))}
              />
            )}
          </span>
        ))}
        {!locked && (
          <Pop label={'Link ' + f.name} align="left" width={300} trigger={<Plus size={14} />}>
            {(close) => (
              <>
                <input
                  autoFocus
                  className="menu-input"
                  value={q}
                  onChange={(e) => set(e.target.value)}
                  placeholder="Find a page…"
                />
                {pages
                  .filter(
                    (r) =>
                      !r.template &&
                      r.id !== p?.id &&
                      (!f.relation || r.parent === f.relation) &&
                      r.title.toLowerCase().includes(q.toLowerCase()),
                  )
                  .slice(0, 70)
                  .map((r) => (
                    <Row
                      key={r.id}
                      active={items.includes(r.id)}
                      onClick={() => {
                        change(
                          items.includes(r.id)
                            ? items.filter((x) => x !== r.id)
                            : onlyOne
                              ? [r.id]
                              : [...items, r.id],
                        )
                        close()
                      }}
                    >
                      {r.title || 'Untitled'}
                    </Row>
                  ))}
              </>
            )}
          </Pop>
        )}
      </div>
    )
  if (['select', 'multi_select', 'status', 'person'].includes(f.type)) {
    const multi = f.type === 'multi_select'
    const tag = (o: string) => <Tag key={o} value={o} dot={f.type === 'status'} shade={f.colours?.[o]} />
    const choices = () =>
      [
        ...new Set([
          ...(f.options || []),
          ...pages
            .filter((r) => r.parent === p?.parent && !!r.props[f.name])
            .flatMap((r) =>
              Array.isArray(r.props[f.name]) ? (r.props[f.name] as string[]) : [stringValue(r.props[f.name])],
            ),
        ]),
      ].filter(Boolean)
    return (
      <Pop
        label={f.name}
        plain
        disabled={locked}
        align="left"
        className="cell-options"
        width={250}
        trigger={items.length ? items.map(tag) : placeholder}
      >
        {(close) => {
          const choose = (o: string) => {
            change(multi ? (items.includes(o) ? items.filter((x) => x !== o) : [...items, o]) : o)
            set('')
            if (!multi) close()
          }
          const options = choices()
          return (
            <>
              <input
                autoFocus
                className="menu-input"
                value={q}
                onChange={(e) => set(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && q.trim()) choose(q.trim())
                }}
                placeholder="Find or add an option…"
              />
              {options
                .filter((o) => o.toLowerCase().includes(q.toLowerCase()))
                .slice(0, 80)
                .map((o) => (
                  <Row key={o} active={items.includes(o)} onClick={() => choose(o)}>
                    {tag(o)}
                  </Row>
                ))}
              {!!q.trim() && !options.includes(q.trim()) && (
                <Row icon={Plus} onClick={() => choose(q.trim())}>
                  Add “{q.trim()}”
                </Row>
              )}
              {items.length > 0 && (
                <>
                  <hr />
                  <Row
                    icon={X}
                    onClick={() => {
                      change(null)
                      close()
                    }}
                  >
                    Clear
                  </Row>
                </>
              )}
            </>
          )
        }}
      </Pop>
    )
  }
  const href =
    f.type === 'email'
      ? 'mailto:' + s
      : f.type === 'phone'
        ? 'tel:' + s
        : f.type === 'url'
          ? s.match(/^https?:/)
            ? s
            : 'https://' + s
          : ''
  if (f.type === 'number' && f.format && typeof v === 'number') {
    if (!editing)
      return (
        <button className="number-read" title={String(v)} onClick={() => edit(true)} disabled={locked}>
          {['bar', 'ring'].includes(f.format) ? (
            <span className="number-progress">
              <i
                className={'progress-' + f.format}
                style={
                  {
                    '--progress': Math.min(100, Math.max(0, (100 * v) / (f.goal || 100))) + '%',
                  } as React.CSSProperties
                }
              />
              {v.toLocaleString('en-GB')} / {f.goal || 100}
            </span>
          ) : (
            formatNumber(v, f.format)
          )}
        </button>
      )
    return (
      <div className="cell-input" onBlur={() => edit(false)}>
        <Input autoFocus value={s} label={f.name} type="number" onCommit={(n) => change(n || null)} />
      </div>
    )
  }
  if (f.type === 'text' && p && 'blocks' in p && s.includes('](')) {
    const tokens = s.split(/(\[[^\]]+\]\([^\s)]+\))/g)
    return (
      <div className="linked-property">
        <span>
          {tokens.map((t, i) => {
            const a = t.match(/^\[([^\]]+)\]\(([^\s)]+)\)$/)
            return a && isLink(a[2]) ? (
              <a key={i} href={a[2]}>
                {a[1]}
              </a>
            ) : (
              t.replace(/\\([\[\]_.-])/g, '$1')
            )
          })}
        </span>
        {!locked && (
          <Pop trigger="Edit" className="small" width={410}>
            {(close) => (
              <LongText
                value={s}
                locked={locked}
                change={(v) => {
                  change(v)
                  close()
                }}
              />
            )}
          </Pop>
        )}
      </div>
    )
  }
  if (f.type === 'text' && (s.length > 70 || s.includes('\n')))
    return (
      <Pop plain align="left" className="long-text" trigger={s} width={410}>
        {(close) => (
          <LongText
            value={s}
            locked={locked}
            change={(v) => {
              change(v)
              close()
            }}
          />
        )}
      </Pop>
    )
  return (
    <div className="cell-input">
      <Input
        value={s}
        label={f.name}
        type={f.type === 'number' ? 'number' : 'text'}
        disabled={disabled}
        placeholder="Empty"
        onCommit={(n) => change(n || null)}
      />
      {s && href && (
        <Btn label="Open link" icon={ArrowUpRight} size={14} onClick={() => act('external', href)} />
      )}
    </div>
  )
}
function decodeSafe(s: string) {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}
function LongText({
  value,
  locked,
  change,
}: {
  value: string
  locked: boolean
  change: (s: string) => void
}) {
  const [s, set] = useState(value)
  return (
    <div className="long-edit">
      <textarea autoFocus value={s} onChange={(e) => set(e.target.value)} disabled={locked} rows={8} />
      {!locked && (
        <Btn className="primary" onClick={() => change(s)}>
          Save
        </Btn>
      )}
    </div>
  )
}
export function PageProperties({ p, inPanel = false }: { p: Page; inPanel?: boolean }) {
  const { byId, pages, update, nav, draft } = useApp()
  const parent = byId.get(p.parent ?? ''),
    db = parent?.db
  const get = calculator(pages)
  const fields: Field[] = db
    ? db.fields
    : Object.keys(p.props).map((name) => ({
        name,
        type: name === 'Date' || name === 'End' ? 'date' : name === 'Participants' ? 'multi_select' : 'text',
      }))
  if (!fields.length && !p.links?.length) return null
  const field = (f: Field) => (
    <div key={f.name} className="prop">
      <span className="prop-name">
        <FieldIcon f={f} />
        {f.name}
      </span>
      <div className="prop-value">
        <Property
          f={f}
          p={p}
          v={get(p, f.name)}
          rich={get.rich(p, f.name)}
          locked={p.locked}
          change={(v) => draft({ props: { [f.name]: v } })}
          button={(props) => update(p.id, { props })}
        />
      </div>
    </div>
  )
  return (
    <div className="page-properties">
      {db && parent && (db.layout || inPanel || fields.length >= 9) ? (
        <RecordFields
          db={parent}
          value={(k) => get(p, k)}
          inPanel={inPanel}
          asTemplate={p.template}
          render={(name) => field(fields.find((f) => f.name === name)!)}
        />
      ) : (
        fields.map(field)
      )}
      {!inPanel &&
        p.links?.map((l) => (
          <div key={l.id} className="prop">
            <span className="prop-name">
              <Link2 size={15} />
              Related
            </span>
            <Btn onClick={() => nav(l.id)}>{byId.get(l.id)?.title || 'Linked page'}</Btn>
          </div>
        ))}
    </div>
  )
}
export function FieldEditor({ db, field, close }: { db: Summary | Page; field?: Field; close: () => void }) {
  const { pages, byId, refresh, reload, doc, flush, toast } = useApp()
  const [f, set] = useState<Field>(field ?? { name: '', type: 'text' })
  const [options, setOptions] = useState(f.options?.join(', ') || '')
  const [error, fail] = useState('')
  const config = db.db!
  const source = config.fields.find((x) => x.name === f.source)
  const target = byId.get(source?.relation || '')?.db
  const other = byId.get(field?.relation || '')
  const [inverse, reverse] = useState(field?.paired ?? '')
  const originalConfig = useRef(JSON.stringify(config))
  // Blurring the description can commit a new page revision while the property editor opens.
  // Re-check the actual schema after flushing. Only schema changes invalidate the property form.
  const currentDatabase = async () => {
    await flush()
    const current = await run<Page>('get', { id: db.id })
    if (current.locked || current.trashed || JSON.stringify(current.db) !== originalConfig.current)
      throw Error('This database has changed. Reopen the property to see the current settings.')
    return current
  }
  const pair = async () => {
    if (!field || !other) return
    try {
      const current = await currentDatabase()
      const result = await run('pairFields', {
        id: db.id,
        name: field.name,
        paired: field.paired ? null : inverse.trim(),
        rev: current.rev,
        targetRevision: other.id === db.id ? current.rev : other.rev,
      })
      close()
      if (doc?.id === db.id) await reload()
      else await refresh()
      toast(result.paired ? 'Two-way relation connected' : 'Disconnected. Existing links kept.')
    } catch (e) {
      fail((e as Error).message)
    }
  }
  const patch = (change: Partial<Field>) => set({ ...f, ...change })
  const save = async () => {
    try {
      if (!f.name.trim()) throw Error('Choose a property name')
      const next = {
        ...f,
        name: f.name.trim(),
        options: options
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      }
      if (
        config.fields.some(
          (x) => x.name !== field?.name && x.name.toLowerCase() === next.name.toLowerCase(),
        ) ||
        config.title.toLowerCase() === next.name.toLowerCase()
      )
        throw Error('That name is already in use')
      if (next.type === 'number' && next.goal !== undefined && next.goal <= 0)
        throw Error('Choose a positive target.')
      if (next.autofill) checkOptions(next, next.autofill)
      if (next.type === 'formula') parseFormula(next.formula || '')
      let current = await currentDatabase()
      if (field && next.name !== field.name)
        current = await run('renameField', { id: db.id, from: field.name, to: next.name, rev: current.rev })
      const updated = current.db!
      if (field) updated.fields = updated.fields.map((x) => (x.name === next.name ? next : x))
      else {
        updated.fields.push(next)
        for (const v of updated.views)
          if (v.visible && !v.visible.includes(next.name)) v.visible.push(next.name)
      }
      await run('update', { id: db.id, patch: { db: updated }, rev: current.rev })
      close()
      if (doc?.id === db.id) await reload()
      else await refresh()
    } catch (e) {
      fail((e as Error).message)
    }
  }
  return (
    <Modal
      title={field ? 'Edit property' : 'New property'}
      close={close}
      footer={
        <>
          <Btn onClick={close}>Cancel</Btn>
          <Btn className="primary" onClick={save}>
            {field ? 'Save property' : 'Add property'}
          </Btn>
        </>
      }
    >
      <FieldLabel label="Name">
        <input
          autoFocus
          disabled={!!field?.paired}
          value={f.name}
          placeholder="Property name"
          onChange={(e) => patch({ name: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void save()
          }}
        />
      </FieldLabel>
      <FieldLabel label="Type">
        <select
          disabled={!!field?.paired}
          value={f.type}
          onChange={(e) => {
            const type = e.target.value as FieldType
            patch({ type, autofill: undefined })
            if (!options && type === 'status') setOptions('Not started, In progress, Done')
          }}
        >
          {fieldTypes.map((type) => (
            <option key={type} value={type}>
              {titleCase(type)}
            </option>
          ))}
        </select>
      </FieldLabel>
      {f.type === 'number' && (
        <FieldLabel label="Display as">
          <select value={f.format || ''} onChange={(e) => patch({ format: e.target.value })}>
            <option value="">Number</option>
            <option value="bar">Progress bar</option>
            <option value="ring">Progress ring</option>
            <option value="pound">Pounds sterling</option>
            <option value="percent">Percentage</option>
          </select>
        </FieldLabel>
      )}
      {f.type === 'number' && ['bar', 'ring'].includes(f.format || '') && (
        <FieldLabel label="Target">
          <input
            type="number"
            min="0.001"
            step="any"
            value={f.goal ?? 100}
            onChange={(e) => patch({ goal: Number(e.target.value) })}
          />
        </FieldLabel>
      )}
      {['select', 'multi_select', 'status', 'person'].includes(f.type) && (
        <FieldLabel label="Options, separated by commas">
          <input value={options} onChange={(e) => setOptions(e.target.value)} />
        </FieldLabel>
      )}
      {fillTypes.includes(f.type) && (
        <FillSettings optional field={f} settings={f.autofill} change={(autofill) => patch({ autofill })} />
      )}
      {f.type === 'formula' && <FormulaPreview db={db} field={f} change={(formula) => patch({ formula })} />}
      {f.type === 'relation' && (
        <FieldLabel label="Link to">
          <select
            disabled={!!field?.paired}
            value={f.relation || ''}
            onChange={(e) => patch({ relation: e.target.value })}
          >
            <option value="">Any page</option>
            {pages
              .filter((p) => p.db)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title || 'Untitled'}
                </option>
              ))}
          </select>
        </FieldLabel>
      )}
      {f.type === 'relation' &&
        f.relation &&
        (field?.type === 'relation' && f.relation === field.relation && field.name === f.name && other?.db ? (
          <div className="relation-settings">
            <FieldLabel label="Two-way relation">
              <input
                list="reverse-options"
                placeholder="Reverse property name"
                value={inverse}
                onChange={(e) => reverse(e.target.value)}
                disabled={!!field.paired}
              />
            </FieldLabel>
            <datalist id="reverse-options">
              {other.db.fields
                .filter(
                  (v) =>
                    v.type === 'relation' &&
                    v.relation === db.id &&
                    (!v.paired || v.paired === field.name) &&
                    (db.id !== other.id || v.name !== field.name),
                )
                .map((v) => (
                  <option key={v.name} value={v.name} />
                ))}
            </datalist>
            <p className="muted">
              {field.paired
                ? 'Edits update both fields. Disconnecting keeps all existing values.'
                : 'Choose an existing reverse relation or enter a new name. Folio will mirror the links in both fields.'}
            </p>
            <Btn className="border" disabled={!inverse.trim()} onClick={pair}>
              {field.paired ? 'Disconnect fields' : 'Connect fields'}
            </Btn>
          </div>
        ) : (
          <p className="muted">To add a two-way relation, save this property and open it again.</p>
        ))}
      {f.type === 'rollup' && (
        <>
          <FieldLabel label="Relation">
            <select value={f.source || ''} onChange={(e) => patch({ source: e.target.value })}>
              <option value="">Choose relation</option>
              {config.fields
                .filter((x) => x.type === 'relation')
                .map((x) => (
                  <option key={x.name}>{x.name}</option>
                ))}
            </select>
          </FieldLabel>
          <FieldLabel label="Property">
            <select value={f.target || '$title'} onChange={(e) => patch({ target: e.target.value })}>
              <option value="$title">Title</option>
              {target?.fields.map((x) => (
                <option key={x.name}>{x.name}</option>
              ))}
            </select>
          </FieldLabel>
          <FieldLabel label="Calculate">
            <select
              value={f.aggregation ?? 'count'}
              onChange={(e) => patch({ aggregation: e.target.value as Field['aggregation'] })}
            >
              {rollups.map((x) => (
                <option key={x} value={x}>
                  {x.replaceAll('_', ' ')}
                </option>
              ))}
            </select>
          </FieldLabel>
        </>
      )}
      {f.type === 'button' && (
        <>
          <StepEditor owner={db} field={f} change={patch} />
          {(!f.steps?.length || !!f.set) && (
            <>
              <FieldLabel label="Set property">
                <select
                  value={Object.keys(f.set || {})[0] || ''}
                  onChange={(e) => patch({ set: e.target.value ? { [e.target.value]: '' } : undefined })}
                >
                  <option value="">Select…</option>
                  {config.fields
                    .filter((x) => !computedTypes.includes(x.type))
                    .map((x) => (
                      <option key={x.name}>{x.name}</option>
                    ))}
                </select>
              </FieldLabel>
              {f.set && (
                <FieldLabel label="Set to">
                  <input
                    value={stringValue(Object.values(f.set)[0])}
                    onChange={(e) => patch({ set: { [Object.keys(f.set!)[0]]: e.target.value } })}
                  />
                </FieldLabel>
              )}
            </>
          )}
        </>
      )}
      {error && <p className="danger">{error}</p>}
    </Modal>
  )
}
