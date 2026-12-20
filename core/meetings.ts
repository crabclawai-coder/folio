import { checkedDate, dateParts } from './dates'
import { stringValue, today, uid, type Page, type PageInput, type Database, type Field } from './types'
import type { Workspace } from './store'

export interface MeetingFields {
  date: string
  attendees: string
}
export function meetingChoices(db: Database, role: keyof MeetingFields) {
  return db.fields.filter((f) =>
    role === 'date' ? f.type === 'date' : ['person', 'multi_select'].includes(f.type),
  )
}
export function validateMeetings(db: Database) {
  const config = db.meetings
  if (!config) return
  for (const key of ['date', 'attendees'] as const) {
    if (!meetingChoices(db, key).some((f) => f.name === config[key]))
      throw Error('Keep the meeting ' + key + ' property or choose another one in Meeting settings.')
  }
}
export function configureMeetings(source: Database, selection: Partial<MeetingFields> = {}): Database {
  const db = structuredClone(source)
  const unique = (name: string) => {
    let next = name,
      n = 1
    const used = [db.title, ...db.fields.map((f) => f.name)].map((x) => x.toLowerCase())
    while (used.includes(next.toLowerCase())) next = name + ' ' + ++n
    return next
  }
  const field = (role: keyof MeetingFields) => {
    const options = meetingChoices(db, role)
    const value = selection[role] ?? db.meetings?.[role]
    if (value) {
      if (!options.some((f) => f.name === value)) throw Error('Choose a compatible ' + role + ' property')
      return value
    }
    if (value === undefined && options.length === 1) return options[0].name
    if (value === undefined && options.length > 1) throw Error('Choose which ' + role + ' property to use')
    const item: Field =
      role === 'date'
        ? { name: unique('Date'), type: 'date' }
        : { name: unique('Attendees'), type: 'multi_select', options: [] }
    db.fields.push(item)
    return item.name
  }
  db.meetings = { date: field('date'), attendees: field('attendees') }
  validateMeetings(db)
  return db
}
export function meetingInfo(p: Pick<Page, 'props' | 'kind' | 'meeting'>, parent?: Database) {
  const db = p.kind === 'row' && p.meeting ? parent : undefined
  const mapped = (role: keyof MeetingFields, other: string) => {
    if (!db) return other
    if (db.meetings) return db.meetings[role]
    const fields = meetingChoices(db, role)
    return fields.length === 1 ? fields[0].name : other
  }
  const start = stringValue(p.props[mapped('date', 'Date')])
  const people = p.props[mapped('attendees', 'Participants')]
  return {
    date: dateParts(start).date,
    participants: (Array.isArray(people) ? people : stringValue(people).split(','))
      .map((x) => x.trim())
      .filter(Boolean),
  }
}
export function meetingInput(
  data: PageInput,
  parent?: Pick<Page, 'id' | 'locked' | 'db' | 'trashed'>,
): PageInput {
  const details = data.props?.Participants
  const people = [
    ...new Set(
      (Array.isArray(details) ? details : stringValue(details).split(','))
        .map((p) => p.trim())
        .filter(Boolean),
    ),
  ]
  const date = checkedDate(stringValue(data.props?.Date) || today())
  const shared = {
    ...data,
    icon: data.icon || '🎙️',
    ...(!data.markdown && !data.blocks
      ? { markdown: '## Agenda\n\n## Notes\n\n## Decisions\n\n## Actions\n\n- [ ] Follow up' }
      : {}),
  }
  if (!parent)
    return { ...shared, kind: 'meeting', parent: null, props: { Date: date, Participants: people } }
  if (!parent.db?.meetings || parent.trashed || parent.locked)
    throw Error('Choose an unlocked meeting database or a standalone note.')
  const names = parent.db.meetings
  return {
    ...shared,
    kind: 'row',
    meeting: true,
    parent: parent.id,
    props: { [names.date]: date, [names.attendees]: people },
  }
}

export interface MeetingSetup {
  id?: string
  revision?: number
  title?: string
  fields?: Partial<MeetingFields>
  makeDefault?: boolean
}
export function setupMeetingDatabase(workspace: Workspace, setup: MeetingSetup) {
  return workspace.transaction(() => {
    let selected: Page
    if (setup.id) {
      const p = workspace.get(setup.id)
      if (!p.db || p.locked) throw Error('Choose an unlocked database')
      if (p.rev !== setup.revision)
        throw Error('Conflict. Read the latest database before changing its meeting properties.')
      const db = configureMeetings(p.db, setup.fields)
      selected = JSON.stringify(db) === JSON.stringify(p.db) ? p : workspace.update(p.id, { db }, p.rev)
    } else {
      if (!setup.title?.trim()) throw Error('Name the new database')
      const db = configureMeetings({
        title: 'Meeting',
        fields: [],
        views: [{ name: 'All meetings', id: uid(), type: 'table' }],
      })
      db.views[0].sorts = [{ field: db.meetings!.date, desc: true }]
      db.views.push({ name: 'Calendar', id: uid(), type: 'calendar', date: db.meetings!.date })
      selected = workspace.create({ kind: 'database', title: setup.title.trim(), icon: '🎙️', db })
    }
    if (setup.makeDefault) workspace.settings({ meetingDatabase: selected.id })
    return selected
  })
}
export function setMeetingDefault(workspace: Workspace, id: string | null, expected: string | null) {
  return workspace.transaction(() => {
    if ((workspace.prefs().meetingDatabase || null) !== expected)
      throw Error('The default has changed. Check the meeting destinations again.')
    const destination = id ? workspace.get(id) : null
    if (destination && (!destination.db?.meetings || destination.locked))
      throw Error('Choose an unlocked meetings database.')
    return workspace.settings({ meetingDatabase: destination?.id || null }).meetingDatabase
  })
}

export function saveMeeting(workspace: Workspace, data: PageInput, expected?: number) {
  return workspace.transaction(() => {
    const id = data.parent === undefined ? workspace.prefs().meetingDatabase : data.parent
    const parent = id ? workspace.get(id) : undefined
    if (expected !== undefined && expected !== parent?.rev)
      throw Error('The meeting database has changed. Check the destination and try again.')
    const event = data.links?.[0]?.id
    if (event) {
      const p = workspace.get(event)
      if (p.kind !== 'event') throw Error('Choose a local calendar event.')
      data = {
        ...data,
        links: [{ id: p.id }, ...data.links!.slice(1)],
        props: { ...data.props, Date: data.props?.Date || p.props.Date },
      }
    }
    return workspace.create(meetingInput(data, parent))
  })
}
export function meetingRows(db: Workspace) {
  const pages = db.list()
  const config = new Map(pages.filter((p) => p.db).map((p) => [p.id, p.db!]))
  return pages
    .filter((p) => !p.template && (p.kind === 'meeting' || p.meeting))
    .map((p) => ({ p, ...meetingInfo(p, config.get(p.parent || '')) }))
    .sort((a, b) => (b.date || b.p.updated).localeCompare(a.date || a.p.updated))
}
