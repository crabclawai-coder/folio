import { useRef, useState } from 'react'
import { GripVertical, Plus, X } from 'lucide-react'
import { arrangeRows } from '../core/arrange'
import { highlightColours, titleCase, type View, type Field, type Summary } from '../core/types'
import type { ViewProps } from './Views'
import { Btn, useApp } from './common'
import { FilterBuilder } from './Filters'

export function useOrdering({
  db,
  view,
  editView,
  visible,
}: Pick<ViewProps, 'db' | 'view' | 'editView' | 'visible'>) {
  const { pages } = useApp()
  const allowed = !db.locked && !view.sorts?.length && view.hierarchy !== 'nested'
  const drag = useRef<{ key: string; type: 'row' | 'field' } | null>(null)
  const [over, mark] = useState<{ key: string; side: 'before' | 'after'; type: string } | null>(null)
  const clear = () => {
    drag.current = null
    mark(null)
  }
  const move = (id: string, anchor: string, side: 'before' | 'after') => {
    const rows = pages.filter((p) => p.parent === db.id && p.kind === 'row')
    editView({ rowOrder: arrangeRows(view, rows, [id], anchor, side) })
  }
  const start = (e: React.DragEvent, type: 'row' | 'field', key: string) => {
    e.dataTransfer.setData('application/folio-reorder', type)
    e.dataTransfer.effectAllowed = 'move'
    drag.current = { type, key }
  }
  const target = (type: 'row' | 'field', key: string) => ({
    'data-drop': over?.key === key && over.type === type ? over.side : undefined,
    onDragOver: (e: React.DragEvent) => {
      const src = drag.current
      if (!src || src.type !== type || src.key === key) return
      e.preventDefault()
      const b = e.currentTarget.getBoundingClientRect()
      const after = type === 'row' ? e.clientY > b.top + b.height / 2 : e.clientX > b.left + b.width / 2
      mark({ type, key, side: after ? 'after' : 'before' })
    },
    onDrop: (e: React.DragEvent) => {
      const src = drag.current
      if (!src || src.type !== type || src.key === key) return
      e.preventDefault()
      e.stopPropagation()
      const b = e.currentTarget.getBoundingClientRect()
      const after = type === 'row' ? e.clientY > b.top + b.height / 2 : e.clientX > b.left + b.width / 2
      if (type === 'row') move(src.key, key, after ? 'after' : 'before')
      else {
        const order = visible.map((f) => f.name).filter((n) => n !== src.key)
        order.splice(order.indexOf(key) + (after ? 1 : 0), 0, src.key)
        editView({ visible: order })
      }
      clear()
    },
  })
  function handle(p: Summary, order: string[]) {
    if (!allowed) return null
    return (
      <button
        type="button"
        className="row-grip"
        title={'Reorder ' + p.title}
        aria-label={'Reorder ' + p.title}
        draggable
        onDragStart={(e) => start(e, 'row', p.id)}
        onDragEnd={clear}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
          e.preventDefault()
          e.stopPropagation()
          const dir = e.key === 'ArrowUp' ? -1 : 1
          const anchor = order[order.indexOf(p.id) + dir]
          if (anchor) move(p.id, anchor, dir < 0 ? 'before' : 'after')
        }}
      >
        <GripVertical size={14} />
      </button>
    )
  }
  return {
    handle,
    row: (p: Summary) => target('row', p.id),
    field: (f: Field) => ({
      ...target('field', f.name),
      draggable: !db.locked,
      onDragStart: (e: React.DragEvent) => start(e, 'field', f.name),
      onDragEnd: clear,
    }),
  }
}
export function ColourRules({
  view,
  fields,
  title,
  update,
}: {
  view: View
  fields: Field[]
  title: string
  update: (next: Partial<View>) => void
}) {
  const rules = view.highlights || []
  const edit = (i: number, patch: Partial<(typeof rules)[number]>) =>
    update({ highlights: rules.map((r, j) => (i === j ? { ...r, ...patch } : r)) })
  return (
    <details className="colour-rules">
      <summary>Conditional colour{rules.length ? ' · ' + rules.length : ''}</summary>
      {!!rules.length && <p className="muted">The first matching rule sets the background.</p>}
      {rules.map((rule, i) => (
        <div className="colour-rule" key={i}>
          <div className="row-actions">
            <span className={'colour-sample ' + rule.colour} />
            <select
              aria-label="Row colour"
              value={rule.colour}
              onChange={(e) => edit(i, { colour: e.target.value as typeof rule.colour })}
            >
              {highlightColours.map((c) => (
                <option key={c} value={c}>
                  {titleCase(c)}
                </option>
              ))}
            </select>
            <span className="spacer" />
            <Btn
              icon={X}
              label="Remove colour"
              onClick={() => update({ highlights: rules.filter((_, j) => i !== j) })}
            />
          </div>
          <FilterBuilder title={title} fields={fields} group={rule} change={(g) => edit(i, g)} />
        </div>
      ))}
      <Btn
        icon={Plus}
        disabled={rules.length >= 20}
        onClick={() =>
          update({
            highlights: [
              ...rules,
              { colour: 'red', match: 'and', filters: [{ field: title, op: 'contains', value: '' }] },
            ],
          })
        }
      >
        Add colour rule
      </Btn>
    </details>
  )
}
