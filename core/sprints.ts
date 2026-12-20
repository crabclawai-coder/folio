import { uid, taskState, stringValue, today, type Database, type Page, type Summary } from './types'
import type { Workspace } from './store'
import { taskPlan } from './projects'

type Stats = {
  total: number
  done: number
  points: number
  earned: number
  blocked: number
  people: { name: string; assigned: number; remaining: number; done: number; count: number }[]
}
export type Sprint = {
  id: string
  name: string
  start: string
  end: string
  capacity: number
  state: 'planned' | 'active' | 'closed'
  tasks: string[]
  snapshot?: Stats
  finished?: string
}
export type Planning = { owner?: string; estimate?: string; cycles: Sprint[] }
export type SprintChange = {
  op: 'save' | 'assign' | 'start' | 'finish' | 'settings' | 'remove'
  cycle?: string
  name?: string
  start?: string
  end?: string
  capacity?: number
  tasks?: string[]
  target?: string
  estimate?: string
  owner?: string
}
const validDate = (s: string) => /^\d{4}-\d\d-\d\d$/.test(s) && today(new Date(s + 'T12:00')) === s
export function sprintPlan(project: Summary | Page, pages: Summary[]) {
  const config = project.db
  if (!config) throw Error('Select a database.')
  const { cycles, owner, estimate } = config.planning || { cycles: [] }
  const links = taskPlan(pages)
  const assigned = new Map(
    cycles.filter((c) => c.state !== 'closed').flatMap((c) => c.tasks.map((k) => [k, c.id] as const)),
  )
  const rows = pages
    .filter((r) => r.parent === project.id && r.kind === 'row' && !r.template && !r.trashed)
    .map((r) => {
      const people = owner ? r.props[owner] : null
      const labels = [...new Set((Array.isArray(people) ? people : [stringValue(people)]).filter(Boolean))]
      const n = estimate ? Number(r.props[estimate]) : 1
      return {
        id: r.id,
        title: r.title,
        rev: r.rev,
        cycle: assigned.get(r.id) || '',
        people: labels.length ? labels : ['Unassigned'],
        points: Number.isFinite(n) && n >= 0 ? n : 0,
        done: taskState(r, config).done,
        blocked: links.info(r.id).state === 'blocked',
      }
    })
  const measure = (items: typeof rows): Stats => {
    const persons = new Map<string, Stats['people'][number]>()
    let points = 0,
      earned = 0,
      done = 0,
      blocked = 0
    for (const r of items) {
      points += r.points
      if (r.done) {
        done++
        earned += r.points
      }
      if (r.blocked) blocked++
      for (const name of r.people) {
        const load = persons.get(name) || { name, assigned: 0, remaining: 0, done: 0, count: 0 }
        load.count++
        const share = r.points / r.people.length
        load.assigned += share
        if (r.done) load.done += share
        else load.remaining += share
        persons.set(name, load)
      }
    }
    return {
      total: items.length,
      done,
      points,
      earned,
      blocked,
      people: [...persons.values()].sort((a, b) => b.remaining - a.remaining),
    }
  }
  return {
    id: project.id,
    rev: project.rev,
    owner,
    estimate,
    rows,
    backlog: measure(rows.filter((r) => !r.cycle && !r.done)),
    cycles: cycles.map((c) => ({ ...c, stats: c.snapshot || measure(rows.filter((r) => r.cycle === c.id)) })),
  }
}
// Suggest a selection only. The normal assignment path validates the plan again on save.
export function suggestLoad(rows: ReturnType<typeof sprintPlan>['rows'], target: Sprint & { stats: Stats }) {
  const load = new Map(target.stats.people.map((p) => [p.name, p.assigned]))
  let budget = target.capacity - target.stats.points
  const selected: string[] = []
  if (target.state === 'closed' || budget <= 0) return selected
  const candidates = rows.filter(
    (r) => !r.done && !r.blocked && !r.cycle && r.points > 0 && r.points <= budget,
  )
  // Re-score as the selection changes. Bound the work for very large backlogs.
  const groups = new Map<string, typeof candidates>()
  for (const row of candidates) {
    const key = JSON.stringify([...row.people].sort())
    const bucket = groups.get(key) || []
    bucket.push(row)
    groups.set(key, bucket)
  }
  const score = (r: (typeof rows)[number]) =>
    r.people.reduce((peak, name) => Math.max(peak, (load.get(name) || 0) + r.points / r.people.length), 0)
  for (const bucket of groups.values()) bucket.sort((a, b) => b.points - a.points)
  while (budget > 0 && selected.length < 500) {
    let best: number = Infinity,
      chosen: typeof candidates | undefined
    for (const bucket of groups.values()) {
      const row = bucket.at(-1)
      if (!row || row.points > budget) continue
      const next = score(row)
      if (next < best) {
        best = next
        chosen = bucket
      }
    }
    if (!chosen) break
    const row = chosen.pop()!
    selected.push(row.id)
    budget -= row.points
    for (const name of row.people) load.set(name, (load.get(name) || 0) + row.points / row.people.length)
  }
  return selected
}
export function changeSprint(config: Database, plan: ReturnType<typeof sprintPlan>, change: SprintChange) {
  const planning: Planning = structuredClone(config.planning || { cycles: [] }),
    cycles = planning.cycles
  const cycle = cycles.find((c) => c.id === change.cycle)
  if (change.op === 'settings') {
    if (
      change.owner &&
      !config.fields.some(
        (f) => ['person', 'select', 'multi_select', 'text'].includes(f.type) && f.name === change.owner,
      )
    )
      throw Error('Choose an owner property.')
    if (change.estimate && !config.fields.some((f) => f.type === 'number' && f.name === change.estimate))
      throw Error('Choose a number property.')
    planning.estimate = change.estimate || undefined
    planning.owner = change.owner || undefined
  } else if (change.op === 'assign') {
    if (change.cycle && (!cycle || cycle.state === 'closed')) throw Error('Choose an open sprint or backlog.')
    const keys = new Set(change.tasks)
    if (!keys.size || plan.rows.filter((r) => keys.has(r.id)).length !== keys.size)
      throw Error('Select tasks from this database.')
    for (const c of cycles) if (c.state !== 'closed') c.tasks = c.tasks.filter((k) => !keys.has(k))
    if (cycle) cycle.tasks.push(...keys)
  } else if (change.op === 'save') {
    if (change.cycle && (!cycle || cycle.state === 'closed')) throw Error('Choose an open sprint.')
    const { start = '', end = '', capacity = 0 } = change,
      name = change.name?.trim()
    if (
      !name ||
      !validDate(start) ||
      !validDate(end) ||
      start > end ||
      !Number.isFinite(capacity) ||
      capacity < 0
    )
      throw Error('Check the name, dates and capacity.')
    const info = { name, start, end, capacity }
    if (cycle) Object.assign(cycle, info)
    else cycles.push({ ...info, id: uid(), tasks: [], state: 'planned' })
  } else {
    if (!cycle || cycle.state === 'closed') throw Error('Choose an open sprint.')
    if (change.op === 'start') {
      if (cycles.some((c) => c.state === 'active')) throw Error('Finish the active sprint first.')
      cycle.state = 'active'
    } else if (change.op === 'remove') {
      if (cycle.state !== 'planned' || cycle.tasks.length)
        throw Error('Only empty planned sprints can be removed.')
      planning.cycles = cycles.filter((c) => c !== cycle)
    } else if (change.op === 'finish') {
      if (cycle.state !== 'active') throw Error('Start this sprint first.')
      const next = cycles.find((c) => c.id === change.target && c.state === 'planned')
      if (change.target && !next) throw Error('Choose a planned sprint or backlog.')
      const report = plan.cycles.find((c) => c.id === cycle.id)!
      cycle.snapshot = report.stats
      cycle.finished = today()
      cycle.state = 'closed'
      if (next) next.tasks.push(...plan.rows.filter((r) => r.cycle === cycle.id && !r.done).map((r) => r.id))
    } else throw Error('Unknown sprint action.')
  }
  return planning
}
export function editSprint(db: Workspace, id: string, rev: number, change: SprintChange, serial: number) {
  return db.transaction(() => {
    const parent = db.get(id)
    if (!parent.db || parent.locked) throw Error('Select an unlocked database.')
    if (parent.rev !== rev || serial !== db.serial) throw Error('Workspace changed. Refresh the plan.')
    const plan = sprintPlan(parent, db.list())
    const planning = changeSprint(parent.db, plan, change)
    const saved = db.update(parent.id, { db: { ...parent.db, planning } }, rev)
    return { rev: saved.rev, planning }
  })
}
export function readSprints(db: Workspace, id: string) {
  return db.readSnapshot(() => ({ ...sprintPlan(db.get(id), db.list()), serial: db.serial }))
}
