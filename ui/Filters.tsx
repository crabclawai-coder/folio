import { Plus, X } from 'lucide-react'
import {
  filterWithoutValue,
  operators,
  stringValue,
  type Field,
  type Filter,
  type FilterGroup,
} from '../core/types'
import { Btn, useApp } from './common'

const allowed = (field?: Field): Filter['op'][] => {
  const shared: Filter['op'][] = ['is', 'is not', 'empty', 'not empty']
  switch (field?.type) {
    case 'date':
    case 'created_time':
    case 'last_edited_time':
      return [
        ...shared,
        'before',
        'after',
        'at least',
        'at most',
        ...operators.slice(operators.indexOf('today')),
      ]
    case 'number':
      return [...shared, 'greater than', 'less than', 'at least', 'at most']
    case 'checkbox':
      return ['is', 'is not', 'empty', 'not empty']
    case 'multi_select':
    case 'relation':
    case 'files':
      return ['contains', 'excludes', 'one of', 'none of', ...shared]
    case 'select':
    case 'status':
    case 'person':
      return [...shared, 'one of', 'none of', 'contains', 'excludes']
    case 'formula':
    case 'rollup':
      return [...operators]
    default:
      return ['contains', 'excludes', 'starts with', 'ends with', ...shared, 'one of', 'none of']
  }
}
const defaultValue = (f?: Field) => (f?.type === 'checkbox' ? true : (f?.options?.[0] ?? ''))
export function FilterBuilder({
  title,
  fields,
  group,
  change,
  remove,
  depth = 1,
}: {
  title: string
  fields: Field[]
  group: FilterGroup
  change: (next: FilterGroup) => void
  remove?: () => void
  depth?: number
}) {
  const { pages } = useApp()
  const { filters, match } = group
  const blank = (): Filter => ({ field: title || fields[0]?.name, op: 'contains', value: '' })
  const replace = (i: number, next: Filter | FilterGroup) =>
    change({ ...group, filters: filters.map((v, j) => (i === j ? next : v)) })
  const drop = (i: number) => {
    if (filters.length === 1 && remove) remove()
    else change({ ...group, filters: filters.filter((_, j) => i !== j) })
  }
  return (
    <section className={'filter-builder level-' + depth}>
      <div className="section-head">
        <b>{depth === 1 ? 'Filters' : 'Filter group'}</b>
        <span className="spacer" />
        {filters.length > 0 && (
          <select
            aria-label={depth === 1 ? 'Match conditions' : 'Match group conditions'}
            value={match}
            onChange={(e) => change({ ...group, match: e.target.value as FilterGroup['match'] })}
          >
            <option value="and">Match all</option>
            <option value="or">Match any</option>
          </select>
        )}
        {remove && <Btn label="Remove group" icon={X} onClick={remove} />}
      </div>
      {filters.map((rule, i) => {
        if ('filters' in rule)
          return (
            <FilterBuilder
              key={i}
              depth={depth + 1}
              title={title}
              fields={fields}
              group={rule}
              change={(n) => replace(i, n)}
              remove={() => drop(i)}
            />
          )
        const f = fields.find((x) => x.name === rule.field)
        const options = allowed(f)
        const edit = (patch: Partial<Filter>) => replace(i, { ...rule, ...patch })
        const value = stringValue(rule.value)
        const many = ['one of', 'none of'].includes(rule.op)
        const date = ['date', 'created_time', 'last_edited_time'].includes(f?.type || '')
        const single =
          !many &&
          (['is', 'is not'].includes(rule.op) || ['multi_select', 'relation'].includes(f?.type || ''))
        const choices =
          f?.type === 'relation'
            ? pages
                .filter((p) => p.parent === f.relation && p.kind === 'row' && !p.template)
                .map((p) => [p.id, p.title || 'Untitled'])
            : (f?.options?.map((o) => [o, o]) ?? [])
        const hints = many ? 'Comma-separated values' : 'Value'
        return (
          <div className="rule filter-rule" key={i}>
            <select
              aria-label="Filter property"
              value={rule.field}
              onChange={(e) => {
                const field = fields.find((x) => x.name === e.target.value)
                edit({ field: e.target.value, op: allowed(field)[0], value: defaultValue(field) })
              }}
            >
              {[title, ...fields.map((f) => f.name)].filter(Boolean).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter condition"
              value={rule.op}
              onChange={(e) => {
                const op = e.target.value as Filter['op']
                edit({ op, value: filterWithoutValue(op) ? undefined : (rule.value ?? defaultValue(f)) })
              }}
            >
              {[...new Set([...options, rule.op])].map((op) => (
                <option key={op} value={op}>
                  {op}
                </option>
              ))}
            </select>
            {!filterWithoutValue(rule.op) &&
              (f?.type === 'checkbox' ? (
                <select
                  aria-label="Filter value"
                  value={value}
                  onChange={(e) => edit({ value: e.target.value === 'true' })}
                >
                  <option value="true">Checked</option>
                  <option value="false">Unchecked</option>
                </select>
              ) : single && choices.length > 0 ? (
                <select
                  aria-label="Filter value"
                  value={value}
                  onChange={(e) => edit({ value: e.target.value })}
                >
                  <option value="">Choose…</option>
                  {value && !choices.some(([v]) => v === value) && <option>{value}</option>}
                  {choices.map(([v, name]) => (
                    <option key={v} value={v}>
                      {name}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  aria-label="Filter value"
                  type={date ? 'date' : f?.type === 'number' ? 'number' : 'text'}
                  placeholder={hints}
                  title={hints}
                  value={value}
                  onChange={(e) =>
                    edit({
                      value: f?.type === 'number' && e.target.value ? Number(e.target.value) : e.target.value,
                    })
                  }
                />
              ))}
            <Btn label="Remove filter" icon={X} onClick={() => drop(i)} />
          </div>
        )
      })}
      <div className="row-actions">
        <Btn icon={Plus} onClick={() => change({ ...group, filters: [...filters, blank()] })}>
          Add filter
        </Btn>
        {depth < 3 && (
          <Btn
            icon={Plus}
            onClick={() =>
              change({
                ...group,
                filters: [...filters, { match: match === 'and' ? 'or' : 'and', filters: [blank()] }],
              })
            }
          >
            Add filter group
          </Btn>
        )}
      </div>
    </section>
  )
}
