import React, { useState } from 'react'
import {
  ArrowDown,
  ArrowDownUp,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  BarChart3,
  Calendar,
  ChartGantt,
  Check,
  ChevronDown,
  ChevronRight,
  Columns3,
  Copy,
  Ellipsis,
  EyeOff,
  FileUp,
  FormInput,
  Group,
  GitBranch,
  LayoutDashboard,
  LayoutGrid,
  List,
  ListFilter,
  Map as MapIcon,
  Mic,
  Plus,
  Search,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  SquareArrowOutUpRight,
  Table2,
  Trash2,
  Type,
  X,
  Zap,
} from 'lucide-react'
import { LayoutEditor } from './RecordLayout'
import { LayoutPanelTop } from 'lucide-react'
import { RepeatTemplates } from './RepeatTemplates'
import { NewRowMenu, rowInput } from './RowTemplates'
import { AutofillDialog } from './Autofill'
import { ImportRows } from './ImportRows'
import { ColourRules, useOrdering } from './Arrange'
import { groupEdit, highlight, selectionText } from '../core/arrange'
import { FilterBuilder } from './Filters'
import { Combined, SourceChoices } from './Combined'
import { Sprints } from './Sprints'
import { ProjectSettings } from './Projects'
import { projectFields, outlineRows } from '../core/projects'
import { aggregate, calculator, groupRows, queryRows, filterCaption } from '../core/compute'
import {
  computedTypes,
  makeView,
  linkedUrl,
  stringValue,
  titleCase,
  uid,
  viewTypes,
  type Field,
  type Page,
  type Rule,
  type Summary,
  type Value,
  type Values,
  type View,
  type ViewType,
} from '../core/types'
import { Btn, FieldLabel, IconOf, Input, Modal, Pop, Row, Tag, run, useApp, type Icon } from './common'
import { Property, FieldIcon, FieldEditor } from './Properties'
import { ReportView, PlotSettings } from './Reports'
import { CardView, DateView, MapView, type ViewProps } from './Views'
import { FormView, FormSettings, formIssue } from './Forms'
import { PageMenu } from './Sidebar'

export const layoutIcons: Record<ViewType, Icon> = {
  table: Table2,
  board: Columns3,
  calendar: Calendar,
  timeline: ChartGantt,
  list: List,
  gallery: LayoutGrid,
  chart: BarChart3,
  dashboard: LayoutDashboard,
  combined: Columns3,
  form: FormInput,
  map: MapIcon,
}

function Grid({
  db,
  rows,
  view,
  visible,
  get,
  editView,
  newRow,
  editField,
}: { editField: (f?: Field) => void } & ViewProps) {
  const { nav, peek, update, refresh, toast, byId } = useApp()
  const arrange = useOrdering({ db, view, editView, visible })
  const [count, more] = useState(75),
    [selected, select] = useState<string[]>([])
  const [filling, fill] = useState(false)
  const [collapsed, collapse] = useState<string[]>([])
  const [folded, fold] = useState<string[]>([])
  const { parent } = projectFields(db)
  const config = db.db!,
    style = view.type,
    locked = db.locked
  const group = config.fields.find((f) => f.name === view.group),
    groups = group ? groupRows(rows, group, get, view) : ([['', rows]] as [string, Summary[]][])
  const outlines = groups.map(([, items]) => outlineRows(items, parent, view.hierarchy, folded))
  const order = [
    ...new Set(
      outlines.flatMap((outline, index) =>
        collapsed.includes(groups[index][0]) ? [] : outline.rows.map((row) => row.id),
      ),
    ),
  ]
  const visit = (id: string, e: React.MouseEvent, forceSide = false) =>
    e.altKey && e.shiftKey
      ? nav(id, 'window')
      : e.metaKey
        ? nav(id, true)
        : peek(id, order, e.altKey ? 'centre' : forceSide ? 'side' : view.openIn)
  const sort = (name: string, desc = false) => editView({ sorts: [{ field: name, desc }] })
  const patch = (r: Summary, name: string, value: Value) => update(r.id, { props: { [name]: value } })
  const toggle = (id: string) => select((x) => (x.includes(id) ? x.filter((v) => v !== id) : [...x, id]))
  const moveField = (f: Field, delta: number) => {
    const fields = [...visible],
      i = fields.indexOf(f)
    if (!fields[i + delta]) return
    fields.splice(i, 1)
    fields.splice(i + delta, 0, f)
    editView({ visible: fields.map((f) => f.name) })
  }
  const resize = (e: React.MouseEvent, name: string) => {
    e.preventDefault()
    const cell = e.currentTarget.parentElement!,
      table = cell.closest('table')!,
      col = table.querySelectorAll('col')[
        Array.from(cell.parentElement!.children).indexOf(cell)
      ] as HTMLElement
    const x = e.clientX,
      orig = cell.offsetWidth
    const width = (n: number) => Math.max(90, Math.min(700, orig + n - x))
    const move = (ev: MouseEvent) => {
      col.style.width = width(ev.clientX) + 'px'
    }
    const up = (ev: MouseEvent) => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      editView({ widths: { ...view.widths, [name]: width(ev.clientX) } })
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }
  let remain = count,
    available = 0
  return (
    <>
      {filling && (
        <AutofillDialog
          db={db}
          rows={rows.filter((r) => selected.includes(r.id))}
          close={(saved) => {
            fill(false)
            if (saved) select([])
          }}
        />
      )}
      {selected.length > 0 && (
        <div className="bulk">
          <b>{selected.length} selected</b>
          <Btn
            icon={Copy}
            onClick={async () => {
              const chosen = rows.filter((p) => selected.includes(p.id))
              await run('copy', { text: selectionText(chosen, visible, get, byId, config.title) })
              toast('Copied ' + chosen.length + ' rows with column headings')
            }}
          >
            Copy rows
          </Btn>
          {!locked && (
            <Btn icon={Sparkles} onClick={() => fill(true)}>
              Autofill
            </Btn>
          )}
          {visible
            .filter((f) => ['status', 'select', 'checkbox'].includes(f.type))
            .map((f) => (
              <Pop key={f.name} trigger={f.name} align="left">
                {(close) => (
                  <>
                    {(f.type === 'checkbox' ? ['true', 'false'] : f.options || []).map((o) => (
                      <Row
                        key={o}
                        onClick={async () => {
                          const items = rows
                            .filter((p) => selected.includes(p.id))
                            .map((p) => ({ id: p.id, rev: p.rev, patch: { props: { [f.name]: o } } }))
                          await run('batch', { items })
                          close()
                          select([])
                          await refresh()
                          toast('Updated ' + items.length + ' pages')
                        }}
                      >
                        {o}
                      </Row>
                    ))}
                  </>
                )}
              </Pop>
            ))}
          <span className="spacer" />
          <Btn onClick={() => select([])}>Clear selection</Btn>
        </div>
      )}
      {groups.map(([key, items], groupIndex) => {
        const outline = outlines[groupIndex]
        const shown = outline.rows.slice(0, Math.max(0, remain))
        if (!collapsed.includes(key)) available += outline.rows.length
        const nested = parent && view.hierarchy === 'nested'
        const indent = (r: Summary) =>
          nested ? (
            <div
              className="indent-row"
              style={{ paddingLeft: Math.min(6, outline.depth.get(r.id) ?? 0) * 14 }}
            >
              {outline.children.has(r.id) ? (
                <Btn
                  size={14}
                  label={(folded.includes(r.id) ? 'Expand ' : 'Collapse ') + r.title}
                  icon={folded.includes(r.id) ? ChevronRight : ChevronDown}
                  onClick={() =>
                    fold((prev) => (prev.includes(r.id) ? prev.filter((id) => id !== r.id) : [...prev, r.id]))
                  }
                />
              ) : (
                <span />
              )}
            </div>
          ) : null
        const subitem = (r: Summary) =>
          parent && !locked && !r.locked ? (
            <Btn
              className="row-child"
              size={13}
              icon={Plus}
              label={'Add sub-item to ' + r.title}
              onClick={() => newRow({ [parent.name]: [r.id] })}
            />
          ) : null
        if (!collapsed.includes(key)) remain -= shown.length
        const fields = style === 'list' ? visible.slice(0, 3) : visible
        const widths = [
          view.widths?.[config.title] || 310,
          ...fields.map(
            (f) =>
              view.widths?.[f.name] ||
              ({ text: 240, url: 220, checkbox: 108, number: 120, date: 155 }[f.type as string] ?? 160),
          ),
          45,
        ]
        const add = () => newRow(groupEdit(group, key))
        const rowOrder = outline.rows.map((r) => r.id)
        return (
          <div key={key} className="table-group">
            {group && (
              <button
                className="group-title"
                onClick={() =>
                  collapse((old) => (old.includes(key) ? old.filter((v) => v !== key) : [...old, key]))
                }
              >
                {collapsed.includes(key) ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                <Tag value={byId.get(key)?.title || key || 'No value'} />
                <small>{items.length}</small>
              </button>
            )}
            {!collapsed.includes(key) &&
              (style === 'list' ? (
                <>
                  {shown.map((r) => (
                    <div className={'list-row' + highlight(view, r, get)} key={r.id} {...arrange.row(r)}>
                      {arrange.handle(r, rowOrder)}
                      {indent(r)}
                      <button className="grow left truncate list-title" onClick={(e) => visit(r.id, e)}>
                        <IconOf p={r} />
                        <span className="truncate">{r.title || 'Untitled'}</span>
                      </button>
                      {subitem(r)}
                      {fields.map((f) => (
                        <div className="list-property" key={f.name}>
                          <Property
                            f={f}
                            v={get(r, f.name)}
                            rich={get.rich(r, f.name)}
                            p={r}
                            locked={locked || r.locked}
                            change={(v) => patch(r, f.name, v)}
                          />
                        </div>
                      ))}
                    </div>
                  ))}
                  {!locked && (
                    <Btn className="new-line" icon={Plus} onClick={add}>
                      New page
                    </Btn>
                  )}
                </>
              ) : (
                <div className="horizontal table-scroll">
                  <table
                    className={
                      'db-table ' +
                      (view.wrap ? 'wrap' : '') +
                      (view.freezeTitle === false ? ' unpinned' : '')
                    }
                    style={{ minWidth: widths.reduce((s, w) => s + w, 0) }}
                  >
                    <colgroup>
                      {widths.map((width, i) => (
                        <col key={i} style={{ width }} />
                      ))}
                    </colgroup>
                    <thead>
                      <tr>
                        <th>
                          <div className="head-cell">
                            <input
                              type="checkbox"
                              aria-label="Select visible rows"
                              disabled={locked}
                              checked={
                                shown.some((r) => !r.locked) &&
                                shown.every((r) => r.locked || selected.includes(r.id))
                              }
                              onChange={(e) =>
                                select(
                                  e.target.checked
                                    ? [
                                        ...new Set([
                                          ...selected,
                                          ...shown.filter((r) => !r.locked).map((r) => r.id),
                                        ]),
                                      ]
                                    : selected.filter((id) => !shown.some((r) => r.id === id)),
                                )
                              }
                            />
                            <Pop
                              align="left"
                              className="head-button"
                              trigger={
                                <>
                                  <Type size={15} />
                                  {config.title}
                                </>
                              }
                            >
                              {(close) => (
                                <>
                                  <Row
                                    icon={ArrowUp}
                                    onClick={() => {
                                      sort(config.title)
                                      close()
                                    }}
                                  >
                                    Sort ascending
                                  </Row>
                                  <Row
                                    icon={ArrowDown}
                                    onClick={() => {
                                      sort(config.title, true)
                                      close()
                                    }}
                                  >
                                    Sort descending
                                  </Row>
                                </>
                              )}
                            </Pop>
                            <span className="col-resize" onMouseDown={(e) => resize(e, config.title)} />
                          </div>
                        </th>
                        {fields.map((f) => (
                          <th key={f.name} {...arrange.field(f)}>
                            <div className="head-cell">
                              <Pop
                                align="left"
                                className="head-button"
                                trigger={
                                  <>
                                    <FieldIcon f={f} />
                                    <span className="truncate">{f.name}</span>
                                    {view.sorts?.some((s) => s.field === f.name) && <ArrowDownUp size={12} />}
                                  </>
                                }
                              >
                                {(close) => (
                                  <>
                                    <Row
                                      icon={Settings2}
                                      disabled={locked}
                                      onClick={() => {
                                        editField(f)
                                        close()
                                      }}
                                    >
                                      Edit property
                                    </Row>
                                    <Row
                                      icon={ArrowUp}
                                      onClick={() => {
                                        sort(f.name)
                                        close()
                                      }}
                                    >
                                      Sort ascending
                                    </Row>
                                    <Row
                                      icon={ArrowDown}
                                      onClick={() => {
                                        sort(f.name, true)
                                        close()
                                      }}
                                    >
                                      Sort descending
                                    </Row>
                                    <Row
                                      icon={Group}
                                      onClick={() => {
                                        editView({ group: f.name })
                                        close()
                                      }}
                                    >
                                      Group by this property
                                    </Row>
                                    <Row
                                      icon={EyeOff}
                                      onClick={() => {
                                        editView({
                                          visible: visible.filter((x) => x !== f).map((x) => x.name),
                                        })
                                        close()
                                      }}
                                    >
                                      Hide in view
                                    </Row>
                                    <hr />
                                    <Row
                                      icon={ArrowLeft}
                                      disabled={locked || visible[0] === f}
                                      onClick={() => {
                                        moveField(f, -1)
                                        close()
                                      }}
                                    >
                                      Move left
                                    </Row>
                                    <Row
                                      icon={ArrowRight}
                                      disabled={locked || visible.at(-1) === f}
                                      onClick={() => {
                                        moveField(f, 1)
                                        close()
                                      }}
                                    >
                                      Move right
                                    </Row>
                                  </>
                                )}
                              </Pop>
                              <span className="col-resize" onMouseDown={(e) => resize(e, f.name)} />
                            </div>
                          </th>
                        ))}
                        <th>
                          <Btn
                            icon={Plus}
                            label="Add property"
                            disabled={locked}
                            onClick={() => editField()}
                          />
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map((r) => (
                        <tr
                          key={r.id}
                          {...arrange.row(r)}
                          className={selected.includes(r.id) ? 'selected' : highlight(view, r, get)}
                        >
                          <td>
                            <div className="title-cell">
                              {arrange.handle(r, rowOrder)}
                              <input
                                type="checkbox"
                                disabled={locked || r.locked}
                                aria-label={'Select ' + r.title}
                                checked={selected.includes(r.id)}
                                onChange={() => toggle(r.id)}
                              />
                              {indent(r)}
                              <button
                                className="open-row"
                                title={'Open ' + r.title}
                                onClick={(e) => visit(r.id, e)}
                              >
                                <IconOf p={r} size={16} />
                              </button>
                              <Input
                                value={r.title}
                                label={'Row title ' + r.title}
                                disabled={locked || r.locked}
                                placeholder="Untitled"
                                onCommit={(title) => update(r.id, { title })}
                              />
                              {subitem(r)}
                              <Btn
                                icon={SquareArrowOutUpRight}
                                label={'Side peek ' + r.title}
                                size={13}
                                className="open-record"
                                onClick={(e) => visit(r.id, e, true)}
                              />
                            </div>
                          </td>
                          {fields.map((f) => (
                            <td key={f.name}>
                              <div className="cell-inner">
                                <Property
                                  f={f}
                                  p={r}
                                  v={get(r, f.name)}
                                  rich={get.rich(r, f.name)}
                                  locked={locked || r.locked}
                                  change={(v) => patch(r, f.name, v)}
                                  button={(props) => update(r.id, { props })}
                                />
                              </div>
                            </td>
                          ))}
                          <td>
                            <Pop trigger={<Ellipsis size={16} />} label={'Row options ' + r.title}>
                              {(close) => <PageMenu p={r} full={false} close={close} />}
                            </Pop>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      {!locked && (
                        <tr>
                          <td>
                            <Btn icon={Plus} className="new-line" onClick={add}>
                              New page
                            </Btn>
                          </td>
                          <td colSpan={1 + fields.length} />
                        </tr>
                      )}
                      <tr>
                        <td>
                          <span>
                            {items.length} {items.length === 1 ? 'page' : 'pages'}
                          </span>
                        </td>
                        {fields.map((f) => {
                          const fn = view.summary?.[f.name]
                          return (
                            <td key={f.name}>
                              <Pop
                                plain
                                className={'calc ' + (fn ? 'enabled' : '')}
                                trigger={
                                  fn
                                    ? titleCase(fn) +
                                      '  ' +
                                      stringValue(
                                        aggregate(
                                          items.map((r) => get(r, f.name)),
                                          fn,
                                        ),
                                      )
                                    : 'Calculate'
                                }
                              >
                                {(close) => (
                                  <>
                                    {[
                                      '',
                                      'count',
                                      'unique',
                                      'filled',
                                      'empty',
                                      'percent_empty',
                                      'percent_filled',
                                      ...(f.type === 'number' || f.type === 'formula'
                                        ? ['sum', 'average', 'median', 'min', 'max', 'range']
                                        : []),
                                      ...(f.type === 'checkbox'
                                        ? ['checked', 'unchecked', 'percent_checked', 'percent_unchecked']
                                        : []),
                                      ...(f.type === 'date' ? ['min', 'max', 'date_span'] : []),
                                    ].map((fn) => (
                                      <Row
                                        key={fn}
                                        onClick={() => {
                                          editView({ summary: { ...view.summary, [f.name]: fn } })
                                          close()
                                        }}
                                      >
                                        {fn ? titleCase(fn) : 'None'}
                                      </Row>
                                    ))}
                                  </>
                                )}
                              </Pop>
                            </td>
                          )
                        })}
                        <td />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              ))}
          </div>
        )
      })}
      {available > count && (
        <Btn className="border" onClick={() => more((n) => n + 100)}>
          Show more rows
        </Btn>
      )}
    </>
  )
}
function ViewEditor({
  db,
  view,
  mode,
  dismiss,
  save,
  remove,
}: {
  db: Page | Summary
  view: View
  mode: string
  dismiss: () => void
  save: (v: View) => void
  remove: () => void
}) {
  const [v, set] = useState<View>(structuredClone(view))
  const update = (patch: Partial<View>) => set((old) => ({ ...old, ...patch }))
  const config = db.db!,
    fields = config.fields,
    all = [config.title, ...fields.map((f) => f.name)]
  const list = fields.map((f) => f.name)
  const visible = v.visible ?? list
  const dateFields = fields.filter((f) => f.type === 'date').map((f) => f.name)
  const combo = (value: string | undefined, items: string[], change: (s: string) => void, none = 'None') => (
    <select value={value ?? ''} onChange={(e) => change(e.target.value)}>
      {none && <option value="">{none}</option>}
      {items.map((i) => (
        <option key={i} value={i}>
          {i}
        </option>
      ))}
    </select>
  )
  const filters = v.filters ?? [],
    sorts = v.sorts ?? []
  return (
    <Modal
      title={mode === 'new' ? 'New view' : mode === 'filter' ? 'Filter and sort' : 'View settings'}
      width={620}
      close={dismiss}
      footer={
        <>
          {mode === 'view' && config.views.length > 1 && (
            <Btn icon={Trash2} className="danger" onClick={remove}>
              Remove view
            </Btn>
          )}
          <span className="spacer" />
          <Btn onClick={dismiss}>Cancel</Btn>
          <Btn
            className="primary"
            disabled={!v.name.trim() || !!formIssue(config, v)}
            onClick={() => save(v)}
          >
            {mode === 'new' ? 'Create view' : 'Apply'}
          </Btn>
        </>
      }
    >
      {mode !== 'filter' && (
        <>
          <FieldLabel label="View name">
            <input autoFocus value={v.name} onChange={(e) => update({ name: e.target.value })} />
          </FieldLabel>
          <div className="layout-grid">
            {viewTypes.map((t) => {
              const I = layoutIcons[t]
              return (
                <button
                  key={t}
                  className={v.type === t ? 'selected' : ''}
                  onClick={() => {
                    const old = v.name === titleCase(v.type)
                    const initial = makeView(t, fields)
                    update({
                      type: t,
                      name: old ? titleCase(t) : v.name,
                      group: initial.group,
                      date: v.date || initial.date,
                      end: v.end || initial.end,
                    })
                  }}
                >
                  <I size={20} />
                  {titleCase(t)}
                </button>
              )
            })}
          </div>
          {['board', 'table', 'list', 'gallery'].includes(v.type) && (
            <FieldLabel label="Open pages in">
              <select
                aria-label="Open pages in"
                value={v.openIn ?? 'page'}
                onChange={(e) => update({ openIn: e.target.value as View['openIn'] })}
              >
                <option value="page">Full page</option>
                <option value="side">Side peek</option>
                <option value="centre">Centre peek</option>
              </select>
            </FieldLabel>
          )}
          {['board', 'table', 'list', 'chart', 'dashboard'].includes(v.type) && (
            <FieldLabel label="Group by">
              {combo(v.group, list, (group) =>
                update({
                  group,
                  subgroup: group && group !== v.subgroup ? v.subgroup : undefined,
                  groupOrder: [],
                  hiddenGroups: [],
                  groupSort: 'manual',
                }),
              )}
            </FieldLabel>
          )}
          {v.type === 'board' && v.group && (
            <FieldLabel label="Sub-group by">
              {combo(
                v.subgroup,
                fields
                  .filter(
                    (f) =>
                      f.name !== v.group &&
                      !computedTypes.includes(f.type) &&
                      !['files', 'url', 'phone', 'email'].includes(f.type),
                  )
                  .map((f) => f.name),
                (subgroup) => update({ subgroup: subgroup || undefined }),
              )}
            </FieldLabel>
          )}
          {v.group && (
            <>
              <FieldLabel label="Group order">
                {combo(
                  v.groupSort || 'manual',
                  ['manual', 'ascending', 'descending'],
                  (order) => update({ groupSort: order as View['groupSort'] }),
                  '',
                )}
              </FieldLabel>
              <label className="rule">
                <input
                  type="checkbox"
                  checked={!!v.hideEmpty}
                  onChange={(e) => update({ hideEmpty: e.target.checked })}
                />
                Hide empty groups
              </label>
              {!!v.hiddenGroups?.length && (
                <Btn onClick={() => update({ hiddenGroups: [] })}>
                  Show {v.hiddenGroups.length} hidden groups
                </Btn>
              )}
            </>
          )}
          {['timeline', 'calendar'].includes(v.type) && (
            <FieldLabel label="Date">{combo(v.date, dateFields, (date) => update({ date }))}</FieldLabel>
          )}
          {v.type === 'timeline' && (
            <FieldLabel label="End date">{combo(v.end, dateFields, (end) => update({ end }))}</FieldLabel>
          )}
          {['chart', 'dashboard'].includes(v.type) && (
            <>
              <PlotSettings fields={fields} value={v} update={update} />
            </>
          )}
          {v.type === 'combined' && <SourceChoices host={db} view={v} update={update} />}
          {v.type === 'form' ? (
            <FormSettings config={config} view={v} update={update} />
          ) : (
            <details className="property-list">
              <summary>Properties shown · {visible.length}</summary>
              {fields.map((f) => (
                <div className="rule" key={f.name}>
                  <label>
                    <input
                      type="checkbox"
                      checked={visible.includes(f.name)}
                      onChange={(e) =>
                        update({
                          visible: e.target.checked
                            ? [...visible, f.name]
                            : visible.filter((n) => n !== f.name),
                        })
                      }
                    />
                    {f.name}
                  </label>
                </div>
              ))}
            </details>
          )}
          {['table', 'board', 'list', 'gallery'].includes(v.type) && (
            <ColourRules title={config.title} fields={fields} view={v} update={update} />
          )}
          {v.type === 'table' && (
            <label className="rule">
              <input
                type="checkbox"
                checked={v.freezeTitle !== false}
                onChange={(e) => update({ freezeTitle: e.target.checked })}
              />
              Freeze title column
            </label>
          )}
          {v.type === 'table' && (
            <label className="rule">
              <input
                type="checkbox"
                checked={!!v.wrap}
                onChange={(e) => update({ wrap: e.target.checked })}
              />
              Wrap long text
            </label>
          )}
        </>
      )}
      {v.type !== 'form' && (
        <>
          <FilterBuilder
            title={config.title}
            fields={fields}
            group={{ filters, match: v.match ?? 'and' }}
            change={update}
          />
          <h3>Sort</h3>
          {sorts.map((s, i) => (
            <div className="rule" key={i}>
              {combo(
                s.field,
                all,
                (field) => update({ sorts: sorts.map((old, j) => (i === j ? { ...s, field } : old)) }),
                '',
              )}
              {combo(
                s.desc ? 'Descending' : 'Ascending',
                ['Ascending', 'Descending'],
                (order) =>
                  update({
                    sorts: sorts.map((old, j) => (i === j ? { ...s, desc: order === 'Descending' } : old)),
                  }),
                '',
              )}
              <Btn
                icon={X}
                label="Remove sort"
                onClick={() => update({ sorts: sorts.filter((_, j) => i !== j) })}
              />
            </div>
          ))}
          <Btn icon={Plus} onClick={() => update({ sorts: [...sorts, { field: all[0], desc: false }] })}>
            Add sort
          </Btn>
        </>
      )}
    </Modal>
  )
}
function Rules({ db, close }: { db: Summary | Page; close: () => void }) {
  const { update } = useApp(),
    config = db.db!,
    fields = config.fields.filter((f) => !computedTypes.includes(f.type))
  const [rules, set] = useState<Rule[]>(config.rules || [])
  const patch = (i: number, part: Partial<Rule>) =>
    set(rules.map((r, j) => (i === j ? { ...r, ...part } : r)))
  return (
    <Modal
      title="Database rules"
      close={close}
      footer={
        <>
          <Btn onClick={close}>Cancel</Btn>
          <Btn
            className="primary"
            onClick={async () => {
              await update(db.id, { db: { ...config, rules } })
              close()
            }}
          >
            Save rules
          </Btn>
        </>
      }
    >
      <p>
        Set one or more properties when a page is added or a value changes. Rules run once per edit on this
        Mac.
      </p>
      {rules.map((rule, i) => (
        <div key={rule.id} className="rule-card">
          <div className="rule">
            <input
              type="checkbox"
              aria-label="Enabled"
              checked={rule.enabled}
              onChange={(e) => patch(i, { enabled: e.target.checked })}
            />
            <select
              value={rule.trigger}
              onChange={(e) =>
                patch(i, {
                  trigger: e.target.value as Rule['trigger'],
                  field: e.target.value === 'create' ? undefined : fields[0]?.name,
                })
              }
            >
              <option value="create">Page added</option>
              <option value="change">Property changed</option>
            </select>
            <Btn
              icon={Trash2}
              label="Remove rule"
              onClick={() => set(rules.filter((r) => r.id !== rule.id))}
            />
          </div>
          {rule.trigger === 'change' && (
            <div className="rule">
              <select
                value={rule.field || ''}
                onChange={(e) => patch(i, { field: e.target.value || undefined, value: null })}
              >
                <option value="">Any property</option>
                {fields.map((f) => (
                  <option key={f.name}>{f.name}</option>
                ))}
              </select>
              {rule.field && (
                <>
                  <span>becomes</span>
                  <input
                    value={stringValue(rule.value)}
                    placeholder="Any value"
                    onChange={(e) => patch(i, { value: e.target.value || null })}
                  />
                </>
              )}
            </div>
          )}
          <FilterBuilder
            fields={fields}
            title=""
            group={rule.where || { match: 'and', filters: [] }}
            change={(where) => patch(i, { where })}
          />
          {Object.entries(rule.set).map(([name, value]) => {
            const { [name]: previous, ...rest } = rule.set
            return (
              <div className="rule" key={name}>
                Set
                <select
                  value={name}
                  onChange={(e) =>
                    patch(i, {
                      set: { ...rest, [e.target.value]: '' },
                      expressions: rule.expressions?.filter((k) => k !== name),
                    })
                  }
                >
                  {fields
                    .filter((f) => !Object.hasOwn(rest, f.name))
                    .map((f) => (
                      <option key={f.name}>{f.name}</option>
                    ))}
                </select>
                <span>to</span>
                <input
                  placeholder="New value"
                  value={stringValue(value)}
                  onChange={(e) => patch(i, { set: { ...rule.set, [name]: e.target.value } })}
                />
                <label title="Calculate a value from stored properties">
                  <input
                    aria-label={'Formula for ' + name}
                    type="checkbox"
                    checked={!!rule.expressions?.includes(name)}
                    onChange={(e) =>
                      patch(i, {
                        expressions: e.target.checked
                          ? [...(rule.expressions || []), name]
                          : (rule.expressions || []).filter((k) => k !== name),
                      })
                    }
                  />{' '}
                  ƒ
                </label>
                <Btn
                  icon={X}
                  label="Remove change"
                  onClick={() =>
                    patch(i, { set: rest, expressions: rule.expressions?.filter((k) => k !== name) })
                  }
                />
              </div>
            )
          })}
          <Btn
            icon={Plus}
            disabled={!fields.some((f) => !Object.hasOwn(rule.set, f.name))}
            onClick={() => {
              const f = fields.find((f) => !Object.hasOwn(rule.set, f.name))
              if (f) patch(i, { set: { ...rule.set, [f.name]: '' } })
            }}
          >
            Add change
          </Btn>
          <details>
            <summary>More actions</summary>
            <label>
              <input
                type="checkbox"
                checked={!!rule.pin}
                onChange={(e) => patch(i, { pin: e.target.checked })}
              />{' '}
              Add to favourites
            </label>
            <FieldLabel label="Remind after (minutes)">
              <input
                type="number"
                min="1"
                max="525600"
                placeholder="No reminder"
                value={rule.alertMinutes ?? ''}
                onChange={(e) =>
                  patch(i, { alertMinutes: e.target.value ? Number(e.target.value) : undefined })
                }
              />
            </FieldLabel>
            <FieldLabel label="Append Markdown">
              <textarea
                rows={3}
                value={rule.append || ''}
                onChange={(e) => patch(i, { append: e.target.value })}
                placeholder="- [ ] Review {{title}}"
              />
            </FieldLabel>
            <p>
              Tick ƒ for a formula using stored values. Changes within one rule read the same values. New
              reminders replace existing ones.
            </p>
          </details>
        </div>
      ))}
      <Btn
        disabled={!fields.length}
        icon={Plus}
        onClick={() => set([...rules, { id: uid(), enabled: true, trigger: 'create', set: {} }])}
      >
        Add rule
      </Btn>
    </Modal>
  )
}
export function DatabaseView({
  db,
  initial,
  embedded = false,
}: {
  db: Page | Summary
  initial?: string
  embedded?: boolean
}) {
  const { pages, create, update, nav, toast, overlay } = useApp()
  const config = db.db!
  const storedKey = 'view.' + db.id
  const [which, choose] = useState(
    () =>
      initial || sessionStorage.getItem(storedKey) || localStorage.getItem(storedKey) || config.views[0].id,
  )
  const [search, setSearch] = useState<string | null>(null)
  const [mode, setMode] = useState('')
  const [field, selectField] = useState<Field | undefined>()
  const [source, paste] = useState<string | null>(null)
  const view = config.views.find((v) => v.id === which) ?? config.views[0]
  const setView = (id: string) => {
    choose(id)
    if (!embedded) {
      sessionStorage.setItem(storedKey, id)
      localStorage.setItem(storedKey, id)
    }
  }
  const editField = (f?: Field) => {
    selectField(f)
    setMode('property')
  }
  const save = async (next: View) => {
    await update(db.id, {
      db: {
        ...config,
        views:
          mode === 'new' ? [...config.views, next] : config.views.map((v) => (v.id === next.id ? next : v)),
      },
    })
    setView(next.id)
    setMode('')
  }
  const remove = async () => {
    if (config.views.length <= 1) return
    const views = config.views.filter((v) => v.id !== view.id)
    await update(db.id, { db: { ...config, views } })
    setView(views[0].id)
    setMode('')
    toast('View removed', () => update(db.id, { db: config }))
  }
  const editView = (patch: Partial<View>) => {
    if (!db.locked) void save({ ...view, ...patch })
  }
  const get = calculator(pages),
    allRows = pages.filter((p) => p.parent === db.id && p.kind === 'row'),
    base = allRows.filter((p) => !p.template)
  const rows = queryRows(base, view, get, search || '')
  const newRow = async (values: Values = {}, title = '', open = true, template?: Summary | null) =>
    create(rowInput(db, pages, view, values, title, template), open)
  const visible = view.visible
    ? view.visible.flatMap((name) => config.fields.filter((f) => f.name === name))
    : config.fields
  const props = { db, rows, view, visible, get, newRow, editView }
  return (
    <div
      className={'database ' + (embedded ? 'embedded' : '')}
      onPaste={(e) => {
        const target = e.target as HTMLElement
        if (db.locked || view.type !== 'table' || !e.currentTarget.contains(target) || !target.closest('td'))
          return
        const table = e.clipboardData.getData('text/plain')
        if (!table.includes('\t')) return
        e.preventDefault()
        e.stopPropagation()
        paste(table)
      }}
      contentEditable={false}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {mode === 'autofill' && <AutofillDialog db={db} rows={rows} close={() => setMode('')} />}
      {source !== null && <ImportRows db={db} view={view.id} initial={source} close={() => paste(null)} />}
      {embedded && (
        <button className="embedded-title" onClick={() => nav(db.id)}>
          <IconOf p={db} size={18} />
          {db.title || 'Untitled database'}
          <ArrowUpRight size={15} />
        </button>
      )}
      <div className="db-tools">
        <div className="view-tabs">
          {config.views.map((v) => {
            const I = layoutIcons[v.type] || Table2
            return (
              <button
                key={v.id}
                title={v.name}
                className={v.id === view.id ? 'current' : ''}
                onClick={() => (v.id === view.id && !db.locked ? setMode('view') : setView(v.id))}
              >
                <I size={15} />
                <span className="truncate">{v.name}</span>
                {v.id === view.id && <ChevronDown size={12} />}
              </button>
            )
          })}
          {!db.locked && <Btn icon={Plus} label="Add view" size={16} onClick={() => setMode('new')} />}
        </div>
        <div className="db-controls">
          {!!config.planning && <Btn label="Sprints" icon={Calendar} onClick={() => setMode('sprints')} />}
          {!!search || search === '' ? (
            <div className="input-icon">
              <Search size={14} />
              <input
                autoFocus
                placeholder="Search rows"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setSearch(null)
                }}
              />
              <Btn icon={X} size={13} label="Clear search" onClick={() => setSearch(null)} />
            </div>
          ) : (
            <Btn icon={Search} label="Search database" onClick={() => setSearch('')} />
          )}
          {!db.locked && (
            <>
              <Btn
                icon={view.type === 'form' ? FormInput : ListFilter}
                label={view.type === 'form' ? 'Edit form' : 'Filter and sort'}
                className={view.filters?.length || view.sorts?.length ? 'accent' : ''}
                onClick={() => setMode(view.type === 'form' ? 'view' : 'filter')}
              />
              <Pop
                label="Database options"
                width={235}
                trigger={<SlidersHorizontal size={16} />}
                className="square"
              >
                {(close) => (
                  <>
                    <Row
                      icon={Settings2}
                      onClick={() => {
                        setMode('view')
                        close()
                      }}
                    >
                      View settings
                    </Row>
                    <Row
                      icon={Plus}
                      onClick={() => {
                        editField()
                        close()
                      }}
                    >
                      Add property
                    </Row>
                    <Row
                      icon={LayoutPanelTop}
                      onClick={() => {
                        close()
                        setMode('layout')
                      }}
                    >
                      Customise page layout
                    </Row>
                    <Row
                      icon={FileUp}
                      onClick={() => {
                        close()
                        paste('')
                      }}
                    >
                      Merge CSV or paste rows
                    </Row>
                    <Row
                      icon={Sparkles}
                      onClick={() => {
                        close()
                        setMode('autofill')
                      }}
                    >
                      Autofill with Glimmer
                    </Row>
                    <Row
                      icon={Mic}
                      onClick={() => {
                        close()
                        overlay({ type: 'meetingSettings', id: db.id })
                      }}
                    >
                      Meeting settings
                    </Row>
                    {config.meetings && (
                      <Row
                        icon={Plus}
                        onClick={() => {
                          close()
                          overlay({ type: 'newMeeting', id: db.id })
                        }}
                      >
                        New meeting note
                      </Row>
                    )}
                    <Row
                      icon={Zap}
                      onClick={() => {
                        setMode('rules')
                        close()
                      }}
                    >
                      Database rules
                    </Row>
                    <Row
                      icon={Calendar}
                      onClick={() => {
                        setMode('repeat')
                        close()
                      }}
                    >
                      Recurring templates
                    </Row>
                    <Row
                      icon={Calendar}
                      onClick={() => {
                        setMode('sprints')
                        close()
                      }}
                    >
                      Sprints and workload
                    </Row>
                    <Row
                      icon={GitBranch}
                      onClick={() => {
                        setMode('project')
                        close()
                      }}
                    >
                      Sub-items and dependencies
                    </Row>
                    <Row
                      icon={ArrowUpRight}
                      onClick={async () => {
                        close()
                        await run('copy', { text: linkedUrl(db.id, view.id) })
                        toast('View link copied')
                      }}
                    >
                      Copy link to view
                    </Row>
                    <Row
                      icon={Check}
                      active={config.task === true}
                      onClick={() => {
                        void update(db.id, { db: { ...config, task: !config.task } })
                        close()
                      }}
                    >
                      Show in My tasks
                    </Row>
                    <Row
                      icon={Copy}
                      onClick={async () => {
                        const next = { ...view, id: uid(), name: view.name + ' copy' }
                        await update(db.id, { db: { ...config, views: [...config.views, next] } })
                        setView(next.id)
                        close()
                      }}
                    >
                      Duplicate view
                    </Row>
                    <hr />
                    <div className="menu-caption">Properties</div>
                    {config.fields.map((f) => (
                      <Row
                        key={f.name}
                        onClick={() => {
                          editField(f)
                          close()
                        }}
                      >
                        {f.name}
                      </Row>
                    ))}
                  </>
                )}
              </Pop>
              <NewRowMenu
                db={db}
                view={view}
                templates={allRows.filter((r) => r.template)}
                add={(template) => newRow({}, '', true, template)}
              />
            </>
          )}
        </div>
      </div>
      {!!(
        view.filters?.length ||
        view.sorts?.length ||
        (view.group && ['list', 'table'].includes(view.type))
      ) && (
        <div className="filter-chips">
          {view.filters?.map((f, i) => (
            <Btn key={i} className="chip" onClick={() => setMode('filter')}>
              {i > 0 && (view.match === 'or' ? 'OR ' : 'AND ')}
              <span>{filterCaption(f)}</span>
            </Btn>
          ))}
          {view.sorts?.map((s, i) => (
            <Btn
              key={'s' + i}
              className="chip"
              icon={s.desc ? ArrowDown : ArrowUp}
              size={13}
              onClick={() => setMode('filter')}
            >
              {s.field}
            </Btn>
          ))}
          {view.group && ['list', 'table'].includes(view.type) && (
            <Btn className="chip" onClick={() => editView({ group: undefined })}>
              {view.group} ×
            </Btn>
          )}
          <Btn
            onClick={() =>
              editView({
                filters: [],
                sorts: [],
                group: ['list', 'table'].includes(view.type) ? undefined : view.group,
              })
            }
          >
            Reset
          </Btn>
        </div>
      )}
      {view.type === 'combined' ? (
        <Combined key={view.id} {...props} search={search || ''} />
      ) : view.type === 'board' || view.type === 'gallery' ? (
        <CardView {...props} />
      ) : view.type === 'calendar' || view.type === 'timeline' ? (
        <DateView {...props} />
      ) : view.type === 'chart' || view.type === 'dashboard' ? (
        <ReportView key={view.id} {...props} search={search || ''} />
      ) : view.type === 'form' ? (
        <FormView key={db.id + view.id} {...props} />
      ) : view.type === 'map' ? (
        <MapView {...props} />
      ) : (
        <Grid key={view.id + (view.hierarchy ?? '')} {...props} editField={editField} />
      )}
      {['new', 'view', 'filter'].includes(mode) && (
        <ViewEditor
          db={db}
          view={mode === 'new' ? makeView('table', config.fields) : view}
          mode={mode}
          dismiss={() => setMode('')}
          save={save}
          remove={remove}
        />
      )}
      {mode === 'property' && <FieldEditor db={db} field={field} close={() => setMode('')} />}
      {mode === 'sprints' && <Sprints db={db} close={() => setMode('')} />}
      {mode === 'project' && <ProjectSettings project={db} view={view} close={() => setMode('')} />}
      {mode === 'layout' && <LayoutEditor db={db} close={() => setMode('')} />}
      {mode === 'repeat' && (
        <RepeatTemplates id={db.id} templates={allRows.filter((r) => r.template)} close={() => setMode('')} />
      )}
      {mode === 'rules' && <Rules db={db} close={() => setMode('')} />}
    </div>
  )
}
