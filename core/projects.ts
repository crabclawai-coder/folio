import {
  dateValue,
  stringValue,
  taskState,
  type Page,
  type Summary,
  type Database,
  type Field,
  type View,
} from './types'
import { linkValues } from './relations'

type Schema = Pick<Summary, 'id' | 'db'>
export type ProjectOptions = {
  parent?: string | null
  dependency?: string | null
  add_parent?: boolean
  add_dependency?: boolean
  view_id?: string
  hierarchy?: View['hierarchy']
}
export function projectFields(project: Schema) {
  const schema = project.db
  const candidates = schema?.fields.filter((f) => f.type === 'relation' && f.relation === project.id) ?? []
  const pick = (field: string | undefined | null, re: RegExp) => {
    if (field === null) return
    if (field !== undefined) return candidates.find((f) => f.name === field)
    const hits = candidates.filter((f) => re.test(f.name.trim()))
    return hits.length === 1 ? hits[0] : undefined
  }
  return {
    candidates,
    parent: pick(schema?.taskLinks?.parent, /^parent(?:[ -]?(task|item))?$/i),
    dependency: pick(schema?.taskLinks?.dependency, /^(depends on|blocked by|dependencies|prerequisites)$/i),
  }
}
type ProjectRow = Pick<Page, 'id' | 'parent' | 'props' | 'template' | 'trashed'>
const ids = (row: ProjectRow, f?: Field) => (f ? linkValues(row.props[f.name]) : [])

// Check only new edges. Reading an old workspace and removing a problematic link
// must stay possible even if other branches contain old loops.
export function validateProjectEdits(
  id: string,
  schema: Database,
  updates: { after: ProjectRow; prior?: ProjectRow }[],
  load: () => ProjectRow[],
) {
  const roles = projectFields({ id, db: schema })
  for (const role of ['parent', 'dependency'] as const) {
    const field = roles[role]
    if (!field) continue
    const links = updates.filter(
      ({ after, prior }) =>
        !after.template &&
        JSON.stringify(ids(after, field)) !== JSON.stringify(prior ? ids(prior, field) : []),
    )
    if (!links.length) continue
    const added = links.flatMap(({ after, prior }) => {
      const active = ids(after, field)
      if (role === 'parent' && active.length > 1)
        throw Error('A sub-item can have only one parent. Change its Parent property to move it.')
      const old = prior ? ids(prior, field) : []
      return active.filter((key) => !old.includes(key)).map((key) => [after.id, key])
    })
    if (!added.length) continue
    const rows = new Map(load().map((row) => [row.id, row]))
    for (const { after } of updates) rows.set(after.id, after)
    for (const [from, to] of added) {
      const seen = new Set<string>(),
        stack = [to]
      while (stack.length) {
        const key = stack.pop()!
        if (key === from)
          throw Error(
            'This link would create a circular ' +
              (role === 'parent' ? 'sub-item hierarchy.' : 'dependency.'),
          )
        if (seen.has(key)) continue
        seen.add(key)
        const row = rows.get(key)
        if (row) for (const next of ids(row, field)) stack.push(next)
      }
    }
  }
}
function append(m: Map<string, string[]>, key: string, id: string) {
  const list = m.get(key) ?? []
  if (!list.includes(id)) list.push(id)
  m.set(key, list)
}

export function taskPlan(pages: Summary[]) {
  const active = pages.filter((r) => !r.trashed && !r.template)
  const index = new Map(active.map((p) => [p.id, p]))
  const roles = new Map(active.filter((p) => p.db).map((p) => [p.id, projectFields(p)]))
  const tasks = active.filter((r) => r.parent && r.kind === 'row' && roles.has(r.parent))
  const parents = new Map<string, string>(),
    children = new Map<string, string[]>()
  const needs = new Map<string, string[]>(),
    unlocks = new Map<string, string[]>(),
    done = new Set<string>(),
    waiting = new Set<string>()
  const missing = new Map<string, string[]>()
  for (const r of tasks) {
    const project = index.get(r.parent!)!
    const { parent, dependency } = roles.get(r.parent!)!
    const up = ids(r, parent)[0]
    if (up && index.has(up) && up !== r.id) {
      parents.set(r.id, up)
      append(children, up, r.id)
    }
    for (const key of ids(r, dependency)) {
      if (!index.has(key)) {
        append(missing, r.id, key)
        continue
      }
      append(needs, r.id, key)
      append(unlocks, key, r.id)
    }
    const state = taskState(r, project.db)
    if (state.done) done.add(r.id)
    else if (/^(blocked|waiting|on hold|paused|stuck)$/i.test(stringValue(state.value))) waiting.add(r.id)
  }
  const info = (id: string) => {
    const subtasks = children.get(id) ?? [],
      prereqs = needs.get(id) ?? []
    const open = prereqs.filter((k) => !done.has(k))
    const unavailable = missing.get(id) ?? []
    const blocks = (unlocks.get(id) ?? []).filter((k) => !done.has(k))
    const manuallyBlocked = waiting.has(id)
    const state = done.has(id)
      ? 'done'
      : manuallyBlocked || open.length || unavailable.length
        ? 'blocked'
        : 'unblocked'
    const task = index.get(id)
    const due = task && dateValue(task, index.get(task.parent ?? '')?.db)
    const conflicts = due
      ? open.filter((key) => {
          const p = index.get(key)!
          const before = dateValue(p, index.get(p.parent ?? '')?.db)
          return before && before.slice(0, 10) > due.slice(0, 10)
        })
      : []
    return {
      state,
      manuallyBlocked,
      parent: parents.get(id),
      subtasks,
      completed: subtasks.filter((k) => done.has(k)).length,
      prereqs,
      open,
      unavailable,
      blocks,
      conflicts,
    }
  }
  const chain = (id: string) => {
    const seen = new Set<string>(),
      stack = info(id).open.slice().reverse()
    const sequence: string[] = []
    while (stack.length) {
      const next = stack.pop()!
      if (next === id || seen.has(next)) continue
      seen.add(next)
      sequence.push(next)
      for (const key of info(next).open.slice().reverse()) stack.push(key)
    }
    return sequence
  }
  return { index, roles, children, parents, info, done, chain }
}

export function outlineRows(
  rows: Summary[],
  field: Field | undefined,
  mode: View['hierarchy'],
  folded: string[],
) {
  const depth = new Map<string, number>(),
    children = new Map<string, string[]>()
  if (!field || !mode || mode === 'flat') return { rows, depth, children }
  if (mode === 'parents') return { rows: rows.filter((r) => !ids(r, field).length), depth, children }
  const index = new Map(rows.map((r) => [r.id, r]))
  const roots: string[] = []
  for (const r of rows) {
    const key = ids(r, field)[0]
    if (!key || r.id === key || !index.has(key)) roots.push(r.id)
    else append(children, key, r.id)
  }
  // A matching child whose parent is filtered out remains visible at depth zero.
  const ordered: Summary[] = [],
    seen = new Set<string>(),
    hidden = new Set(folded)
  function add(id: string) {
    const stack: [string, number, boolean][] = [[id, 0, true]]
    while (stack.length) {
      const [key, level, show] = stack.pop()!
      if (seen.has(key)) continue
      seen.add(key)
      if (show) {
        depth.set(key, level)
        ordered.push(index.get(key)!)
      }
      const below = children.get(key) ?? []
      for (let i = below.length - 1; i >= 0; i--) stack.push([below[i], level + 1, show && !hidden.has(key)])
    }
  }
  roots.forEach(add)
  for (const r of rows) if (!seen.has(r.id)) add(r.id)
  return { rows: ordered, depth, children }
}
