import type { Workspace } from './store'
import { today, addDays, uid } from './types'

export const frequencies = ['day', 'weekday', 'week', 'month', 'year'] as const
export type Pattern = {
  start: string
  time: string
  every: number
  unit: (typeof frequencies)[number]
  enabled: boolean
}
export type Schedule = Pattern & {
  template: string
  database: string
  version: string
  next: string
  last?: string
  error?: string
}
const prefix = 'recurrence:'
const local = (now: Date) => today(now) + 'T' + now.toTimeString().slice(0, 5)
export function nextTime(pattern: Pattern, after: string) {
  const { start, time, every, unit } = pattern
  const origin = new Date(start + 'T12:00:00')
  if (
    !/^\d{4}-\d\d-\d\d$/.test(start) ||
    today(origin) !== start ||
    origin.getFullYear() < 1900 ||
    origin.getFullYear() > 9800 ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) ||
    !frequencies.includes(unit) ||
    !Number.isInteger(every) ||
    every < 1 ||
    every > 99 ||
    (unit === 'weekday' && every !== 1)
  )
    throw Error('Choose a valid start date, time and interval.')
  const target = after.slice(0, 10)
  let date = start
  if (unit === 'weekday') {
    if (date < target) date = target
    if (date + 'T' + time <= after) date = addDays(date, 1)
    while ([0, 6].includes(new Date(date + 'T12:00:00').getDay())) date = addDays(date, 1)
  } else if (start + 'T' + time <= after) {
    if (unit === 'day' || unit === 'week') {
      const gap = every * (unit === 'week' ? 7 : 1)
      const elapsed = (Date.parse(target) - Date.parse(start)) / 86400000
      date = addDays(start, Math.floor(elapsed / gap) * gap)
      if (date + 'T' + time <= after) date = addDays(date, gap)
    } else {
      const gap = every * (unit === 'year' ? 12 : 1)
      const months =
        (Number(target.slice(0, 4)) - origin.getFullYear()) * 12 +
        Number(target.slice(5, 7)) -
        1 -
        origin.getMonth()
      const slot = (n: number) => {
        const d = new Date(origin.getFullYear(), origin.getMonth() + n * gap + 1, 0, 12)
        d.setDate(Math.min(origin.getDate(), d.getDate()))
        return today(d)
      }
      const n = Math.floor(months / gap)
      date = slot(n)
      if (date + 'T' + time <= after) date = slot(n + 1)
    }
  }
  return date + 'T' + time
}
function all(db: Workspace): Schedule[] {
  return db.sqlite
    .prepare("SELECT value FROM meta WHERE key GLOB 'recurrence:*'")
    .all()
    .map((r) => JSON.parse(String(r.value)))
}
export function schedules(db: Workspace, database: string) {
  const target = db.get(database)
  if (!target.db) throw Error('Choose a database.')
  return all(db).filter((s) => s.database === target.id)
}
function save(db: Workspace, s: Schedule) {
  db.exec('INSERT OR REPLACE INTO meta VALUES(?,?)', prefix + s.template, JSON.stringify(s))
  return s
}
export function setSchedule(
  db: Workspace,
  database: string,
  template: string,
  version: string,
  pattern: Pattern | null,
  now = new Date(),
) {
  return db.transaction(() => {
    const parent = db.get(database)
    if (!parent.db || parent.locked) throw Error('Choose an unlocked database.')
    const previous = all(db).find((s) => s.template === template)
    if ((previous && previous.database !== parent.id) || (previous?.version || '') !== version)
      throw Error('This schedule changed. Reopen the schedule list.')
    if (pattern === null) {
      if (!previous) throw Error('Missing schedule.')
      db.exec('DELETE FROM meta WHERE key=?', prefix + template)
      return null
    }
    const row = db.get(template)
    if (row.id !== template || row.parent !== parent.id || !row.template || row.kind !== 'row')
      throw Error('Choose a template in this database.')
    const { start, time, every, unit, enabled } = pattern
    const next = nextTime(pattern, local(now))
    return save(db, {
      database: parent.id,
      template,
      version: uid(),
      start,
      time,
      every,
      unit,
      enabled: enabled === true,
      next,
      last: previous?.last,
    })
  })
}
export function runDue(db: Workspace, now = new Date()) {
  const stamp = local(now)
  const results: string[] = []
  for (const due of all(db)
    .filter((s) => s.enabled && s.next <= stamp)
    .slice(0, 50)) {
    const current = () => all(db).find((s) => s.template === due.template && s.version === due.version)
    try {
      const id = db.transaction(() => {
        if (!current()) return
        const parent = db.get(due.database)
        const row = db.get(due.template)
        const result = db.createFromTemplate(parent.id, {
          expected: parent.rev,
          template: row.id,
          templateRevision: row.rev,
        })
        save(db, { ...due, next: nextTime(due, stamp), last: stamp, error: undefined, version: uid() })
        return result.id
      })
      if (id) results.push(id)
    } catch (e) {
      db.transaction(() => {
        if (current()) save(db, { ...due, enabled: false, version: uid(), error: (e as Error).message })
      })
    }
  }
  return results
}
