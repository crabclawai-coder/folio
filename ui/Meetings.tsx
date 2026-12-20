import { useState } from 'react'
import { CalendarDays, Database as DatabaseIcon, Mic, Plus, ChevronRight, ArrowUpRight } from 'lucide-react'
import { meetingChoices, meetingInfo, configureMeetings, type MeetingFields } from '../core/meetings'
import { type Page, type Summary, stringValue, today, linkedUrl } from '../core/types'
import { blocksText } from '../core/blocks'
import { Btn, FieldLabel, Modal, Pop, Row, run, useApp, when, IconOf } from './common'
export function MeetingDestination({
  value,
  onChange,
  all = false,
  label = 'File meeting in',
}: {
  value: string
  onChange: (v: string) => void
  all?: boolean
  label?: string
}) {
  const { pages } = useApp()
  const destinations = pages.filter((p) => p.db?.meetings && !p.template)
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {all && <option value="*">All meeting notes</option>}
      <option value="">Standalone notes</option>
      {!!value && value !== '*' && !destinations.some((p) => p.id === value) && (
        <option disabled value={value}>
          Unavailable database
        </option>
      )}
      {destinations.map((p) => (
        <option key={p.id} value={p.id} disabled={!all && p.locked}>
          {p.title || 'Untitled'}
          {p.locked ? ' · Locked' : ''}
        </option>
      ))}
    </select>
  )
}
function firstChoice(p: Summary | undefined, role: keyof MeetingFields) {
  if (!p?.db) return ''
  if (p.db.meetings) return p.db.meetings[role]
  const options = meetingChoices(p.db, role)
  if (options.length === 1 && (role === 'date' || options[0].type === 'person')) return options[0].name
  return (
    options.find((f) =>
      role === 'date'
        ? /^(date|meeting date|when)$/i.test(f.name)
        : /^(attendees|participants|people)$/i.test(f.name),
    )?.name || ''
  )
}
export function MeetingSettings({ id }: { id?: string }) {
  const { index, pages, byId, overlay, toast, refresh, flush, nav, reload, doc } = useApp()
  const current = index.prefs.meetingDatabase || ''
  const [target, setTarget] = useState(id || '')
  const [name, rename] = useState('My meetings')
  const [date, setDate] = useState(firstChoice(byId.get(id || ''), 'date'))
  const [people, attendees] = useState(firstChoice(byId.get(id || ''), 'attendees'))
  const [chosen, select] = useState(current)
  const [makeDefault, toggle] = useState(false)
  const [busy, work] = useState(false)
  const [error, problem] = useState('')
  const active = byId.get(target)
  const configured = active?.db?.meetings
  const exists = !!configured
  const updated = !!target && !exists
  const choose = (key: string) => {
    const p = byId.get(key)
    setTarget(key)
    setDate(firstChoice(p, 'date'))
    attendees(firstChoice(p, 'attendees'))
    problem('')
    toggle(false)
  }
  const commit = async () => {
    if (busy) return
    work(true)
    problem('')
    try {
      await flush()
      if (updated) {
        if (target !== 'new' && !active?.db) throw Error('Choose an available database')
        const made = await run<Page>('meetingDatabase', {
          id: active?.id,
          revision: active?.rev,
          title: active ? undefined : name,
          fields: { date, attendees: people },
          makeDefault,
        })
        if (doc?.id === made.id) await reload()
        else await refresh()
        overlay(null)
        toast('Meeting database ready')
        if (!active) await nav(made.id)
      } else {
        await run('meetingDefault', { id: (exists ? target : chosen) || null, expected: current || null })
        await refresh()
        overlay(null)
        toast('Meeting destination saved')
      }
    } catch (e) {
      problem((e as Error).message)
    } finally {
      work(false)
    }
  }
  const field = (role: keyof MeetingFields) => {
    if (!active?.db) return null
    const next = configureMeetings(active.db, { date: '', attendees: '' }).meetings!
    const options = meetingChoices(active.db, role)
    return (
      <FieldLabel label={role === 'date' ? 'Date property' : 'Attendees property'}>
        <select
          value={role === 'date' ? date : people}
          aria-label={role === 'date' ? 'Date property' : 'Attendees property'}
          onChange={(e) => (role === 'date' ? setDate : attendees)(e.target.value)}
        >
          <option value="">Add {next[role]}</option>
          {options.map((f) => (
            <option key={f.name}>{f.name}</option>
          ))}
        </select>
      </FieldLabel>
    )
  }
  const disabled =
    busy ||
    !!active?.locked ||
    (target === 'new' && !name.trim()) ||
    (!updated && current === (exists ? target : chosen))
  return (
    <Modal
      title="Meeting databases"
      close={() => overlay(null)}
      width={490}
      footer={
        <>
          <Btn onClick={() => overlay(null)}>Close</Btn>
          <Btn disabled={disabled} className="primary" onClick={commit}>
            {updated
              ? active
                ? 'Set up database'
                : 'Create database'
              : exists
                ? 'Make default'
                : 'Save default'}
          </Btn>
        </>
      }
    >
      {!id && (
        <>
          <FieldLabel label="Default for new notes and recordings">
            <MeetingDestination
              label="Default meeting database"
              value={chosen}
              onChange={(v) => {
                select(v)
                choose('')
              }}
            />
          </FieldLabel>
          <p className="muted">
            You can choose another destination for individual notes. Your existing notes stay where they are.
          </p>
          <hr />
          <FieldLabel label="Set up a meeting database">
            <select
              aria-label="Set up a meeting database"
              value={target}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="">Choose a database…</option>
              <option value="new">Create a new database</option>
              {pages
                .filter((p) => p.db && !p.template && !p.locked)
                .sort((a, b) => a.title.localeCompare(b.title))
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title || 'Untitled'}
                    {p.db?.meetings ? ' · Configured' : ''}
                  </option>
                ))}
            </select>
          </FieldLabel>
        </>
      )}
      {active && (
        <div className="meeting-configured">
          <IconOf p={active} />
          <strong className="truncate">{active.title}</strong>
          {target === current && <span className="tag">Default</span>}
        </div>
      )}
      {target === 'new' && (
        <FieldLabel label="Database name">
          <input autoFocus aria-label="Database name" value={name} onChange={(e) => rename(e.target.value)} />
        </FieldLabel>
      )}
      {configured ? (
        <>
          <p className="muted">
            Meeting dates use <b>{configured.date}</b>. Participants use <b>{configured.attendees}</b>.
          </p>
          <Btn className="border" icon={Plus} onClick={() => overlay({ type: 'newMeeting', id: target })}>
            Add meeting here
          </Btn>
        </>
      ) : (
        updated && (
          <>
            {field('date')}
            {field('attendees')}
            <p className="muted">
              {active
                ? 'Only new meeting notes will use these properties. Existing rows and their contents stay unchanged.'
                : 'Includes Date and Attendees properties, a table and a calendar.'}
            </p>
            <label className="mention-toggle">
              <input type="checkbox" checked={makeDefault} onChange={(e) => toggle(e.target.checked)} />
              Use by default for new meetings
            </label>
          </>
        )
      )}
      {error && (
        <p role="alert" className="danger">
          {error}
        </p>
      )}
    </Modal>
  )
}

export function MeetingStrip({ p }: { p: Page }) {
  const { pages, byId, act, nav, update, overlay, flush } = useApp()
  const event = p.kind === 'event'
  const linkedEvents = (p.links || [])
    .map((l) => byId.get(l.id))
    .filter((e): e is Summary => e?.kind === 'event' && !e.trashed)
  const notes = event
    ? pages.filter(
        (r) => (r.kind === 'meeting' || r.meeting) && !r.template && r.links?.some((l) => l.id === p.id),
      )
    : []
  const sections = event
    ? []
    : p.blocks
        .filter((b) => b.type === 'heading' && b.id)
        .map((b) => ({ id: b.id!, title: blocksText([b]).trim() }))
        .filter((h) =>
          /^(agenda|transcript|summary|notes|decisions|action items|actions|follow.up)$/i.test(h.title),
        )
  const candidates = pages.filter(
    (r) => r.kind === 'event' && !r.template && !linkedEvents.some((e) => e.id === r.id),
  )
  const attach = async (id: string, remove = false) => {
    await flush()
    const current = await run<Page>('get', { id: p.id })
    if (current.rev !== p.rev) throw Error('This note has changed. Please open it again.')
    await update(
      p.id,
      { links: remove ? (p.links || []).filter((l) => l.id !== id) : [...(p.links || []), { id }] },
      p.rev,
    )
  }
  return (
    <div className="meeting-strip">
      {event ? (
        <>
          <Btn icon={Mic} onClick={() => act('newMeeting', p.id)}>
            New meeting note
          </Btn>
          {notes.map((n) => (
            <Btn key={n.id} icon={ArrowUpRight} onClick={() => nav(n.id)}>
              {n.title || 'Untitled'}
            </Btn>
          ))}
        </>
      ) : (
        <>
          {linkedEvents.map((e) => (
            <div key={e.id} className="meeting-event">
              <Btn icon={CalendarDays} onClick={() => nav(e.id)}>
                {e.title || 'Untitled'} · {when(stringValue(e.props.Date))}
              </Btn>
              {!p.locked && (
                <Pop trigger="•••" label={'Options for ' + e.title}>
                  {(close) => (
                    <Row
                      onClick={() => {
                        close()
                        void attach(e.id, true)
                      }}
                    >
                      Unlink event from this note
                    </Row>
                  )}
                </Pop>
              )}
            </div>
          ))}
          {!p.locked && candidates.length > 0 && (
            <Pop
              trigger={
                <>
                  <CalendarDays size={15} />
                  Link event
                </>
              }
              width={320}
              align="left"
            >
              {(close) => (
                <EventChoices
                  rows={candidates}
                  select={(id) => {
                    close()
                    void attach(id)
                  }}
                />
              )}
            </Pop>
          )}
          {sections.map((h) => (
            <Btn key={h.id} onClick={() => nav(linkedUrl(p.id, undefined, h.id))}>
              {h.title}
            </Btn>
          ))}
          {p.parent && byId.get(p.parent)?.db?.meetings && (
            <Btn label="Open meeting database" icon={DatabaseIcon} onClick={() => nav(p.parent!)}>
              <span className="truncate">{byId.get(p.parent)?.title}</span>
              <ChevronRight size={13} />
            </Btn>
          )}
          {p.meeting &&
            !byId.get(p.parent || '')?.db?.meetings &&
            p.parent &&
            byId.get(p.parent)?.db &&
            !byId.get(p.parent)?.locked && (
              <Btn icon={DatabaseIcon} onClick={() => overlay({ type: 'meetingSettings', id: p.parent! })}>
                Meeting settings
              </Btn>
            )}
        </>
      )}
    </div>
  )
}
function EventChoices({ rows, select }: { rows: Summary[]; select: (id: string) => void }) {
  const [q, change] = useState('')
  const result = rows
    .filter((p) => (p.title + ' ' + stringValue(p.props.Date)).toLowerCase().includes(q.toLowerCase()))
    .sort(
      (a, b) =>
        Math.abs(Date.parse(stringValue(a.props.Date)) - Date.now()) -
        Math.abs(Date.parse(stringValue(b.props.Date)) - Date.now()),
    )
  return (
    <>
      <input
        autoFocus
        placeholder="Filter events"
        aria-label="Filter events"
        value={q}
        onChange={(e) => change(e.target.value)}
      />
      {result.slice(0, 100).map((p) => (
        <Row key={p.id} onClick={() => select(p.id)}>
          {p.title} ·{' '}
          {stringValue(p.props.Date).slice(0, 10) === today() ? 'Today' : when(stringValue(p.props.Date))}
        </Row>
      ))}
      {!result.length && <p className="muted">No matching events.</p>}
    </>
  )
}
export const dateOfMeeting = (p: Summary, map: Map<string, Summary>) =>
  meetingInfo(p, map.get(p.parent || '')?.db).date
