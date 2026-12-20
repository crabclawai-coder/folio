import { useState, type ReactNode } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  Eye,
  EyeOff,
  GripVertical,
  LayoutPanelTop,
  PanelRight,
  Pin,
  Plus,
  RotateCcw,
  Search,
  X,
} from 'lucide-react'
import {
  completeLayout,
  blankLayout,
  layoutLists,
  moveProperty,
  visibleLayout,
  layoutHasPanel,
  type RecordLayout,
} from '../core/layout'
import { calculator } from '../core/compute'
import { stringValue, type Page, type Summary, type Value } from '../core/types'
import { Btn, Modal, useApp } from './common'

type RecordBook = Page | Summary
export function LayoutEditor({ db, close }: { db: RecordBook; close: () => void }) {
  const { pages, update, toast, byId, panel, setPanel } = useApp()
  const [initial] = useState(() => db)
  const config = initial.db!
  const [draft, change] = useState(() => completeLayout(config))
  const [reset, setReset] = useState(false)
  const [query, search] = useState('')
  const [error, fail] = useState('')
  const [pending, saving] = useState(false)
  const [drag, startDrag] = useState('')
  const sampleRows = pages.filter((p) => p.parent === db.id && !p.template)
  const [example, preview] = useState(sampleRows[0]?.id || '')
  const [side, flip] = useState(false)
  const sample = sampleRows.find((p) => p.id === example)
  const get = calculator(pages)
  const value = (key: string) => (sample ? get(sample, key) : undefined)
  function display(k: string) {
    const v = value(k),
      f = config.fields.find((s) => s.name === k)
    if (Array.isArray(v) && f?.type === 'relation')
      return v.map((id) => byId.get(id)?.title || 'Linked row').join(', ')
    if (f?.type === 'files' && Array.isArray(v))
      return v.length ? (v.length === 1 ? '1 file' : v.length + ' files') : ''
    if (f?.type === 'checkbox') return v ? 'Checked' : 'Unchecked'
    return stringValue(v)
  }
  const sections = draft.sections
  const labels = [
    'Pinned',
    'Properties',
    ...sections.map((s, i) => s.title || 'Section ' + (i + 1)),
    'Hidden',
  ]
  const lists = layoutLists(draft)
  const save = async () => {
    try {
      saving(true)
      const layout = reset ? undefined : completeLayout(config, draft)
      await update(initial.id, { db: { ...config, layout } }, initial.rev)
      close()
      if (panel === 'properties' && (!layout || !layoutHasPanel(layout))) setPanel(null)
      toast(reset ? 'Restored the original page layout' : 'Page layout saved')
    } catch (e) {
      fail((e as Error).message)
    } finally {
      saving(false)
    }
  }
  const set = (v: RecordLayout) => {
    setReset(false)
    fail('')
    change(v)
  }
  const modify = (fn: (s: RecordLayout) => void) => {
    const v = structuredClone(draft)
    fn(v)
    set(v)
  }
  function move(name: string, group: number, before?: string) {
    try {
      set(moveProperty(draft, name, group, before))
    } catch (e) {
      fail((e as Error).message)
    }
  }
  function shiftSection(index: number, dir: number) {
    modify((v) => {
      const [s] = v.sections.splice(index, 1)
      v.sections.splice(index + dir, 0, s)
    })
  }
  const add = () => {
    let n = sections.length + 1
    while (sections.some((s) => s.title === 'Section ' + n)) n++
    modify((v) => {
      v.sections.push({ title: 'Section ' + n, fields: [] })
    })
    search('')
    requestAnimationFrame(() => {
      const el = [...document.querySelectorAll<HTMLInputElement>('.layout-name')].at(-1)
      el?.select()
      el?.scrollIntoView({ block: 'nearest' })
    })
  }
  const toggleEmpty = (name: string) =>
    modify((v) => {
      v.hideEmpty = v.hideEmpty.includes(name)
        ? v.hideEmpty.filter((k) => k !== name)
        : [...v.hideEmpty, name]
    })
  const displaySide = side && layoutHasPanel(draft)
  const shown = visibleLayout(draft, value, { panel: displaySide })
  function renderPreview(keys: string[]) {
    return keys.map((k) => (
      <div key={k} className="sample-key">
        <span className="truncate">{k}</span>
        <span className="truncate">{display(k) || 'Empty'}</span>
      </div>
    ))
  }
  return (
    <Modal
      title="Page layout"
      width={905}
      close={close}
      className="layout-builder"
      footer={
        <>
          <Btn
            icon={RotateCcw}
            disabled={pending}
            onClick={() => {
              set(blankLayout(config))
              setReset(true)
              search('')
              flip(false)
            }}
          >
            Reset layout
          </Btn>
          <span className="spacer" />
          <Btn onClick={close}>Cancel</Btn>
          <Btn className="primary" disabled={pending} onClick={save}>
            Apply to all pages
          </Btn>
        </>
      }
    >
      <div className="layout-intro">
        Arrange properties for every row in <b>{db.title || 'Untitled database'}</b>. These settings leave the
        values and database views unchanged.
      </div>
      {error && (
        <div role="alert" className="danger">
          {error}
        </div>
      )}
      <div className="record-layout-grid">
        <div className="layout-edit">
          <div className="layout-tools">
            <div className="layout-search">
              <Search size={15} />
              <input
                aria-label="Find property to arrange"
                placeholder="Find a property"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </div>
            <label>
              <input
                type="checkbox"
                checked={!!draft.compact}
                onChange={() =>
                  modify((v) => {
                    v.compact = !v.compact
                  })
                }
              />
              Compact
            </label>
          </div>
          <div className="layout-buckets">
            {lists.map((list, i) => {
              const at = i - 2,
                section = sections[at],
                hidden = i === lists.length - 1
              const fields = list.filter((k) => k.toLowerCase().includes(query.trim().toLowerCase()))
              const I = i === 0 ? Pin : hidden ? EyeOff : LayoutPanelTop
              return (
                <section
                  key={i}
                  className="layout-part"
                  onDragOver={(e) => {
                    if (drag) {
                      e.preventDefault()
                      e.dataTransfer.dropEffect = 'move'
                    }
                  }}
                  onDrop={(e) => {
                    if (drag) {
                      e.preventDefault()
                      move(drag, i)
                      startDrag('')
                    }
                  }}
                >
                  {hidden && (
                    <Btn icon={Plus} className="add-section" onClick={add}>
                      Add section
                    </Btn>
                  )}
                  <div className="layout-legend">
                    {section ? (
                      <>
                        <input
                          className="layout-name"
                          aria-label={'Section ' + (at + 1) + ' name'}
                          value={section.title}
                          maxLength={100}
                          onChange={(e) =>
                            modify((v) => {
                              v.sections[at].title = e.target.value
                            })
                          }
                        />
                        <Btn
                          icon={ArrowUp}
                          label={'Move section ' + (at + 1) + ' up'}
                          disabled={!at}
                          onClick={() => shiftSection(at, -1)}
                        />
                        <Btn
                          icon={ArrowDown}
                          label={'Move section ' + (at + 1) + ' down'}
                          disabled={at === sections.length - 1}
                          onClick={() => shiftSection(at, 1)}
                        />
                        <Btn
                          icon={X}
                          label={'Remove section ' + (at + 1)}
                          onClick={() =>
                            modify((v) => {
                              v.primary.push(...v.sections[at].fields)
                              v.sections.splice(at, 1)
                            })
                          }
                        />
                      </>
                    ) : (
                      <>
                        <I size={14} />
                        <b>{labels[i]}</b>
                        <span className="muted">
                          {list.length}
                          {!i ? ' of 15' : ''}
                        </span>
                        <span className="spacer" />
                      </>
                    )}
                    {i === 1 && (
                      <label>
                        <input
                          type="checkbox"
                          checked={!!draft.panel}
                          onChange={() =>
                            modify((v) => {
                              v.panel = !v.panel
                            })
                          }
                        />
                        In details panel
                      </label>
                    )}
                  </div>
                  {section && (
                    <div className="section-options">
                      <label>
                        <input
                          type="checkbox"
                          checked={!!section.panel}
                          onChange={() =>
                            modify((v) => {
                              v.sections[at].panel = !v.sections[at].panel
                            })
                          }
                        />
                        In details panel
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={!!section.collapsed}
                          onChange={() =>
                            modify((v) => {
                              v.sections[at].collapsed = !v.sections[at].collapsed
                            })
                          }
                        />
                        Start collapsed
                      </label>
                    </div>
                  )}
                  {!fields.length && (
                    <div className="empty-slot">
                      {query.trim()
                        ? 'No matching properties'
                        : i === 0
                          ? 'Drop key properties here to keep them under the title'
                          : hidden
                            ? 'Hidden fields stay available through Show all'
                            : 'Drop a property here'}
                    </div>
                  )}
                  {fields.map((name) => {
                    const pos = list.indexOf(name),
                      hide = draft.hideEmpty.includes(name)
                    return (
                      <div
                        key={name}
                        className={'layout-key ' + (drag === name ? 'moving' : '')}
                        draggable
                        onDragStart={(e) => {
                          startDrag(name)
                          e.dataTransfer.setData('application/x-folio-field', name)
                          e.dataTransfer.effectAllowed = 'move'
                        }}
                        onDragEnd={() => startDrag('')}
                        onDrop={(e) => {
                          if (drag) {
                            e.stopPropagation()
                            e.preventDefault()
                            move(drag, i, name)
                            startDrag('')
                          }
                        }}
                      >
                        <GripVertical size={14} />
                        <span className="truncate grow" title={name}>
                          {name}
                        </span>
                        <select
                          aria-label={'Place ' + name}
                          value={i}
                          onChange={(e) => move(name, Number(e.target.value))}
                        >
                          {labels.map((label, n) => (
                            <option key={n} value={n}>
                              {label}
                            </option>
                          ))}
                        </select>
                        <Btn
                          icon={hide ? EyeOff : Eye}
                          className={hide ? 'active' : ''}
                          label={'Hide ' + name + ' when empty'}
                          aria-pressed={hide}
                          disabled={hidden}
                          onClick={() => toggleEmpty(name)}
                        />
                        <Btn
                          icon={ArrowUp}
                          label={'Move ' + name + ' up'}
                          disabled={!pos}
                          onClick={() => move(name, i, list[pos - 1])}
                        />
                        <Btn
                          icon={ArrowDown}
                          label={'Move ' + name + ' down'}
                          disabled={pos === list.length - 1}
                          onClick={() => move(name, i, list[pos + 2])}
                        />
                      </div>
                    )
                  })}
                </section>
              )
            })}
          </div>
        </div>
        <div className="layout-preview">
          <div className="layout-tools">
            <b>Preview</b>
            <span className="spacer" />
            {layoutHasPanel(draft) && (
              <Btn icon={PanelRight} onClick={() => flip(!side)}>
                {displaySide ? 'Page' : 'Details'}
              </Btn>
            )}
          </div>
          {!!sampleRows.length && (
            <select
              aria-label="Preview a database row"
              value={example}
              onChange={(e) => preview(e.target.value)}
            >
              {sampleRows.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.title || 'Untitled'}
                </option>
              ))}
            </select>
          )}
          <div className={'layout-sample ' + (draft.compact ? 'compact' : '')}>
            <h3>{displaySide ? 'Details' : sample?.title || 'New page'}</h3>
            {!!shown.pinned.length && <div className="sample-pins">{renderPreview(shown.pinned)}</div>}
            {renderPreview(shown.primary)}
            {shown.sections.map((s, i) => (
              <details key={i} open={!s.collapsed}>
                <summary>{s.title}</summary>
                {renderPreview(s.fields)}
              </details>
            ))}
            {!displaySide && (
              <div className="sample-text">
                {sample?.preview?.slice(0, 145) || 'Your page contents appear here.'}
              </div>
            )}
          </div>
          <p className="muted">
            Drag fields or choose where they go. The eye controls whether empty values appear. Hidden fields
            can still be found in search.
          </p>
        </div>
      </div>
    </Modal>
  )
}

export function RecordFields({
  db,
  value,
  render,
  inPanel = false,
  asTemplate = false,
}: {
  db: Summary
  value: (k: string) => Value | undefined
  render: (name: string) => ReactNode
  inPanel?: boolean
  asTemplate?: boolean
}) {
  const { panel, setPanel } = useApp()
  const [reveal, show] = useState(asTemplate)
  const [search, find] = useState<string | null>(null)
  const [builder, edit] = useState(false)
  const [toggled, toggle] = useState<Record<string, boolean>>({})
  const layout = completeLayout(db.db!)
  const details = layoutHasPanel(layout)
  const query = search?.trim() || ''
  const visible = visibleLayout(layout, value, { panel: inPanel, reveal, query })
  const hidden = layout.hidden.length + layout.hideEmpty.length
  const count =
    visible.pinned.length +
    visible.primary.length +
    visible.hidden.length +
    visible.sections.flatMap((s) => s.fields).length
  const controls = (
    <div className="record-controls">
      {search === null ? (
        <Btn label="Find a property" icon={Search} onClick={() => find('')} />
      ) : (
        <div className="layout-search">
          <Search size={15} />
          <input
            autoFocus
            aria-label="Find a property"
            value={search}
            placeholder="Find a property"
            onChange={(e) => find(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                find(null)
              }
            }}
          />
          <Btn label="Clear property search" icon={X} onClick={() => find(null)} />
        </div>
      )}
      {!query && !!hidden && (
        <Btn icon={reveal ? EyeOff : Eye} onClick={() => show(!reveal)}>
          {reveal ? 'Use layout' : 'Show all'}
        </Btn>
      )}
      <span className="spacer" />
      {details && !inPanel && (
        <Btn
          className={panel === 'properties' ? 'active' : ''}
          icon={PanelRight}
          onClick={() => setPanel(panel === 'properties' ? null : 'properties')}
        >
          Details
        </Btn>
      )}
      {!db.locked && <Btn icon={LayoutPanelTop} label="Customise page layout" onClick={() => edit(true)} />}
    </div>
  )
  return (
    <div className={'record-fields ' + (layout.compact ? 'compact ' : '') + (inPanel ? 'in-panel' : '')}>
      {!!visible.pinned.length && <div className="property-strip">{visible.pinned.map(render)}</div>}
      {controls}
      {visible.primary.map(render)}
      {visible.sections.map((group) => {
        const expanded = Object.hasOwn(toggled, group.title) ? toggled[group.title] : !group.collapsed
        return (
          <div className={'record-group ' + (expanded ? 'expanded' : '')} key={group.title}>
            <button
              className="record-heading"
              aria-expanded={expanded}
              onClick={() => toggle({ ...toggled, [group.title]: !expanded })}
            >
              <ChevronRight size={15} />
              <span className="truncate">{group.title}</span>
              <small>{group.fields.length}</small>
            </button>
            <div className="record-values">{group.fields.map(render)}</div>
          </div>
        )
      })}
      {!!visible.hidden.length && (
        <div className="record-group expanded">
          <span className="record-heading">Hidden properties</span>
          {visible.hidden.map(render)}
        </div>
      )}
      {!count && !!query && <div className="empty-slot">No properties match your search</div>}
      {builder && <LayoutEditor db={db} close={() => edit(false)} />}
    </div>
  )
}
