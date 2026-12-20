import { useReminders } from './DateMentions'
import { rowInput } from './RowTemplates'
import { coverPosition } from '../core/art'
import { reviewDue, reviewOwner } from '../core/wiki'
import { ReviewStatus } from './Wiki'
import { History } from 'lucide-react'
import { useState, useEffect } from 'react'
import {
  ArrowRight,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Circle,
  CircleCheck,
  Clock,
  Database,
  FilePlus2,
  FileStack,
  Filter,
  Inbox,
  LayoutTemplate,
  MessageSquare,
  Mic,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react'
import {
  dateValue,
  linkedUrl,
  isTaskDb,
  newDatabase,
  stringValue,
  taskState,
  today,
  type Page,
  type Summary,
} from '../core/types'
import {
  Btn,
  Empty,
  IconOf,
  PageLink,
  Pop,
  Row,
  Tag,
  ago,
  coverNames,
  coverUrl,
  navName,
  pathFor,
  run,
  useApp,
  when,
} from './common'
import { CalendarView } from './Views'
import { meetingInfo } from '../core/meetings'
import { dateOfMeeting, MeetingDestination } from './Meetings'
import { FileList, ImportRecording } from './Files'
import { calendarItems } from '../core/dates'
import { taskPlan } from '../core/projects'
import type { ChecklistItem } from '../core/types'

function Tasks() {
  const [checks, show] = useState(false)
  return (
    <>
      <div className="search-tabs task-tabs">
        <button className={!checks ? 'current' : ''} onClick={() => show(false)}>
          Database tasks
        </button>
        <button className={checks ? 'current' : ''} onClick={() => show(true)}>
          Page checklists
        </button>
      </div>
      {checks ? <Checklists /> : <TaskList />}
    </>
  )
}
function Checklists() {
  const { index, nav, byId, refresh, toast } = useApp()
  const [items, set] = useState<ChecklistItem[]>([]),
    [filter, choose] = useState('Open'),
    [query, search] = useState(''),
    [limit, more] = useState(75)
  useEffect(() => {
    let alive = true
    void run<ChecklistItem[]>('checklists').then((r) => {
      if (alive) set(r)
    })
    return () => {
      alive = false
    }
  }, [index.serial])
  const shown = items.filter(
    (item) =>
      (filter === 'All' || item.checked === (filter === 'Done')) &&
      (item.title + ' ' + item.text).toLowerCase().includes(query.toLowerCase()),
  )
  const tick = async (item: ChecklistItem) => {
    const saved = await run<Page>('tick', { ...item, checked: !item.checked })
    await refresh()
    toast(item.checked ? 'Item reopened' : 'Item completed', async () => {
      await run('tick', { ...item, rev: saved.rev })
      await refresh()
    })
  }
  const jump = (item: ChecklistItem) => nav(linkedUrl(item.page, undefined, item.block))
  return (
    <section>
      <div className="filter-bar">
        <div className="input-icon grow">
          <Search size={16} />
          <input
            placeholder="Filter by checklist item or page…"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </div>
        <small className="muted">{shown.length} items</small>
        <Pop
          className="subtle"
          label="Checklist status"
          trigger={
            <>
              {filter}
              <ChevronDownTiny />
            </>
          }
        >
          {(close) => (
            <>
              {['Open', 'Done', 'All'].map((s) => (
                <Row
                  key={s}
                  active={s === filter}
                  onClick={() => {
                    choose(s)
                    close()
                  }}
                >
                  {s}
                </Row>
              ))}
            </>
          )}
        </Pop>
      </div>
      <div className="task-list">
        {shown.slice(0, limit).map((item) => (
          <div key={item.page + item.block} className={'task-line ' + (item.checked ? 'complete' : '')}>
            <Btn
              label={item.checked ? 'Reopen item' : 'Complete item'}
              className="task-check"
              icon={item.checked ? CircleCheck : Circle}
              disabled={item.locked}
              onClick={() => tick(item)}
            />
            <button title={item.text} className="task-title truncate" onClick={() => jump(item)}>
              {item.text || 'Untitled item'}
            </button>
            <button className="task-source" onClick={() => nav(item.page)}>
              <IconOf p={byId.get(item.page)} size={13} />
              <span className="truncate">{item.title}</span>
            </button>
          </div>
        ))}
      </div>
      {!shown.length && (
        <Empty icon={CircleCheck} title="No matching items">
          Use a to-do list block on any page to add items here.
        </Empty>
      )}
      {shown.length > limit && <Btn onClick={() => more((n) => n + 100)}>Show more</Btn>}
    </section>
  )
}

export function TaskList({ compact = false }: { compact?: boolean }) {
  const { pages, byId, nav, create, update, toast } = useApp()
  const dbs = pages.filter(isTaskDb)
  const plan = taskPlan(pages)
  const [filter, setFilter] = useState('Open'),
    [from, setFrom] = useState(''),
    [q, setQ] = useState(''),
    [owner, setOwner] = useState(''),
    [count, setCount] = useState(60)
  const dbSet = new Set(dbs.map((d) => d.id))
  const base = pages.filter((p) => p.kind === 'row' && !p.template && p.parent && dbSet.has(p.parent))
  const detail = (r: Summary) => {
    const parent = byId.get(r.parent!)!,
      db = parent.db
    const state = taskState(r, db)
    const who = db?.fields.find((f) => /owner|assignee|person|specialist|responsible/i.test(f.name))?.name
    const assigned = who ? stringValue(r.props[who]) : ''
    return { parent, db, state, assigned, due: dateValue(r, db).slice(0, 10) }
  }
  const owners = [...new Set(base.map((r) => detail(r).assigned).filter(Boolean))].sort()
  const rank = (r: Summary) =>
    ({ critical: 0, urgent: 0, p0: 0, high: 1, p1: 1, medium: 2, normal: 2, p2: 2, low: 3, later: 3 })[
      stringValue(r.props.Priority).toLowerCase()
    ] ?? 4
  const rows = base
    .filter((r) => {
      const { state, due, assigned } = detail(r)
      if ((from && r.parent !== from) || (owner && owner !== assigned)) return false
      if (q && !(r.title + ' ' + Object.values(r.props).join(' ')).toLowerCase().includes(q.toLowerCase()))
        return false
      return (
        filter === 'All' ||
        (filter === 'Done'
          ? state.done
          : !state.done &&
            (filter === 'Open' ||
              (filter === 'Blocked' && plan.info(r.id).state === 'blocked') ||
              (filter === 'Unblocked' && plan.info(r.id).state === 'unblocked') ||
              (filter === 'Blocking others' && plan.info(r.id).blocks.length > 0) ||
              (filter === 'Today' && due === today()) ||
              (filter === 'Overdue' && due && due < today())))
      )
    })
    .sort(
      (a, b) =>
        (detail(a).due || 'zzz').localeCompare(detail(b).due || 'zzz') ||
        rank(a) - rank(b) ||
        b.updated.localeCompare(a.updated),
    )
  const addTask = async (source?: string) => {
    const parent = source || from || dbs.find((p) => p.title === 'My tasks')?.id
    let db = parent ? byId.get(parent) : undefined
    if (!db) {
      const p = await create(
        { title: 'My tasks', kind: 'database', db: newDatabase(true), icon: '✅' },
        false,
      )
      await create({ parent: p.id })
      return
    }
    await create(rowInput(db, pages))
  }
  return (
    <section className="task-section">
      <div className="section-head">
        {compact ? (
          <button className="section-caption" onClick={() => nav('tasks')}>
            <CircleCheck size={17} />
            My tasks
            <ChevronRight size={14} />
          </button>
        ) : (
          <span className="muted">
            {rows.length} {rows.length === 1 ? 'task' : 'tasks'}
          </span>
        )}
        <div className="spacer" />
        <Pop
          label="Task status"
          className="subtle"
          trigger={
            <>
              {filter}
              <ChevronDownTiny />
            </>
          }
        >
          {(close) => (
            <>
              {['Open', 'Today', 'Overdue', 'Blocked', 'Unblocked', 'Blocking others', 'Done', 'All'].map(
                (f) => (
                  <Row
                    key={f}
                    active={f === filter}
                    onClick={() => {
                      setFilter(f)
                      close()
                    }}
                  >
                    {f}
                  </Row>
                ),
              )}
            </>
          )}
        </Pop>
        <Pop
          label="Filter task databases"
          width={286}
          trigger={<Filter size={15} />}
          className={'square ' + (from || owner ? 'accent' : '')}
        >
          {(close) => (
            <>
              <div className="menu-caption">Database</div>
              <Row
                active={!from}
                onClick={() => {
                  setFrom('')
                  close()
                }}
              >
                All databases
              </Row>
              {dbs.map((d) => (
                <Row
                  key={d.id}
                  active={d.id === from}
                  onClick={() => {
                    setFrom(d.id)
                    close()
                  }}
                >
                  {d.title}
                </Row>
              ))}
              <hr />
              <div className="menu-caption">Assigned to</div>
              <Row
                active={!owner}
                onClick={() => {
                  setOwner('')
                  close()
                }}
              >
                Everyone
              </Row>
              {owners.map((o) => (
                <Row
                  key={o}
                  active={owner === o}
                  onClick={() => {
                    setOwner(o)
                    close()
                  }}
                >
                  {o}
                </Row>
              ))}
            </>
          )}
        </Pop>
        {dbs.length && !from ? (
          <Pop
            label="New task"
            className={compact ? 'subtle' : 'primary'}
            width={260}
            trigger={
              <>
                <Plus size={16} />
                New task
              </>
            }
          >
            {(close) => (
              <>
                <div className="menu-caption">Add to</div>
                {dbs.map((d) => (
                  <Row
                    key={d.id}
                    icon={Database}
                    onClick={() => {
                      close()
                      void addTask(d.id)
                    }}
                  >
                    {d.title}
                  </Row>
                ))}
                <hr />
                <Row
                  icon={Plus}
                  onClick={() => {
                    close()
                    void addTask()
                  }}
                >
                  Personal task list
                </Row>
              </>
            )}
          </Pop>
        ) : (
          <Btn icon={Plus} className={compact ? 'subtle' : 'primary'} onClick={() => addTask()}>
            New task
          </Btn>
        )}
      </div>
      {!compact && (
        <div className="filter-bar">
          <div className="input-icon">
            <Search size={16} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter tasks…" />
          </div>
          {from && <Btn onClick={() => setFrom('')}>{byId.get(from)?.title} ×</Btn>}
          {owner && <Btn onClick={() => setOwner('')}>{owner} ×</Btn>}
        </div>
      )}
      <div className="task-list">
        {rows.slice(0, compact ? 6 : count).map((r) => {
          const { parent, state, due, assigned } = detail(r)
          const info = plan.info(r.id)
          const toggle = async () => {
            const f = state.field
            if (!f) {
              await nav(r.id)
              return
            }
            const next =
              f.type === 'checkbox'
                ? !state.done
                : state.done
                  ? (f.options?.find((o) => !taskState({ props: { [f.name]: o } }, parent.db).done) ??
                    'Not started')
                  : (f.options?.find((o) => taskState({ props: { [f.name]: o } }, parent.db).done) ?? 'Done')
            await update(r.id, { props: { [f.name]: next } })
            toast(state.done ? 'Task reopened' : 'Task completed', () =>
              update(r.id, { props: { [f.name]: state.value ?? null } }),
            )
          }
          return (
            <div key={r.id} className={'task-line ' + (state.done ? 'complete' : '')}>
              <Btn
                icon={state.done ? CircleCheck : Circle}
                className="task-check"
                label={state.done ? 'Reopen task' : 'Complete task'}
                disabled={r.locked}
                onClick={toggle}
              />
              <button
                className="task-title truncate"
                onClick={(e) => nav(r.id, e.altKey && e.shiftKey ? 'window' : e.metaKey)}
              >
                {r.title || 'Untitled'}
              </button>
              {!compact && info.state === 'blocked' && (
                <button
                  className="wait-badge truncate"
                  title={
                    info.open.map((k) => byId.get(k)?.title).join('\n') ||
                    'Review the task status or its linked items'
                  }
                  onClick={() => nav(r.id)}
                >
                  {info.open.length
                    ? 'Waiting on ' + info.open.length
                    : info.manuallyBlocked
                      ? 'Blocked'
                      : 'Missing link'}
                </button>
              )}
              {!compact && !!info.subtasks.length && (
                <span className="task-progress" title="Sub-items complete">
                  {info.completed}/{info.subtasks.length}
                </span>
              )}
              {!compact && <span className="assignee truncate">{assigned}</span>}
              {r.props.Priority && <Tag value={r.props.Priority} />}
              <button className="task-source truncate" onClick={() => nav(parent.id)} title={parent.title}>
                <IconOf p={parent} size={13} />
                <span className="truncate">{parent.title}</span>
              </button>
              {!!due && (
                <span className={'due ' + (due < today() && !state.done ? 'late' : '')}>
                  {due === today() ? 'Today' : when(due)}
                </span>
              )}
            </div>
          )
        })}
        {!rows.length && (
          <div className="empty-compact">
            <CircleCheck size={18} />
            {base.length ? 'No tasks match these filters.' : 'Your task databases will appear here.'}
            <button className="text-link" onClick={() => addTask()}>
              Add a task
            </button>
          </div>
        )}
      </div>
      {rows.length > (compact ? 6 : count) && (
        <button className="more" onClick={() => (compact ? nav('tasks') : setCount((c) => c + 60))}>
          {compact ? 'View all ' + rows.length + ' tasks' : 'Show more'}
          <ArrowRight size={14} />
        </button>
      )}
    </section>
  )
}
function ChevronDownTiny() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12">
      <path stroke="currentColor" strokeWidth="1.4" d="M2 4l4 4 4-4" fill="none" />
    </svg>
  )
}
function Recent() {
  const { index, byId, pages, nav, act, create } = useApp()
  const [offset, setOffset] = useState(0)
  const recent = index.prefs.recent.map((id) => byId.get(id)).filter((p): p is Summary => !!p && !p.trashed)
  const items = [
    ...new Set([
      ...recent,
      ...pages.filter((p) => p.favourite),
      ...pages.filter((p) => !p.parent && !p.template),
      ...pages.filter((p) => p.kind !== 'row').sort((a, b) => b.updated.localeCompare(a.updated)),
    ]),
  ].slice(0, 25)
  if (!items.length)
    return (
      <div className="start-grid">
        {[
          { icon: FilePlus2, title: 'New page', sub: 'Start with a blank canvas', onClick: () => create() },
          {
            icon: LayoutTemplate,
            title: 'Use a template',
            sub: 'Plan a project or a meeting',
            onClick: () => act('templates'),
          },
          {
            icon: Upload,
            title: 'Import',
            sub: 'Bring in an existing workspace',
            onClick: () => act('import'),
          },
        ].map((o) => (
          <button key={o.title} onClick={o.onClick}>
            <o.icon size={22} />
            <b>{o.title}</b>
            <span>{o.sub}</span>
          </button>
        ))}
      </div>
    )
  return (
    <section className="recents">
      <div className="section-head">
        <div className="section-caption">
          <Clock3 size={16} />
          {recent.length ? 'Recently visited' : 'Your pages'}
        </div>
        <div className="spacer" />
        <Btn
          label="Previous pages"
          disabled={!offset}
          icon={ChevronLeft}
          onClick={() => setOffset(Math.max(0, offset - 4))}
        />
        <Btn
          label="More pages"
          disabled={offset + 4 >= items.length}
          icon={ChevronRight}
          onClick={() => setOffset(offset + 4)}
        />
      </div>
      <div className="recent-grid">
        {items.slice(offset, offset + 4).map((p, i) => {
          const art = p.cover || p.image || coverNames[(offset + i + 1) % coverNames.length]
          return (
            <button
              key={p.id}
              className="recent-card"
              title={p.title}
              onClick={(e) => nav(p.id, e.altKey && e.shiftKey ? 'window' : e.metaKey)}
            >
              <div
                className="recent-cover"
                style={{
                  backgroundImage: 'url("' + coverUrl(art) + '")',
                  backgroundPosition: p.cover ? coverPosition(p.coverFocus) : 'center',
                }}
              />
              <div className="recent-icon">
                <IconOf p={p} size={24} />
              </div>
              <strong>{p.title || 'Untitled'}</strong>
              <small>
                {p.kind === 'database' ? <Database size={12} /> : <Clock size={12} />} Edited{' '}
                {ago(p.updated).toLowerCase()}
              </small>
            </button>
          )
        })}
      </div>
    </section>
  )
}
function HomeView() {
  const { index, nav, pages, act, create, byId } = useApp()
  const hour = new Date().getHours(),
    name = index.prefs.user.split(' ')[0]
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  const upcoming = pages
    .filter(
      (p) =>
        !p.template &&
        (['event', 'meeting'].includes(p.kind) || p.meeting) &&
        dateOfMeeting(p, byId).slice(0, 10) >= today(),
    )
    .sort((a, b) => dateOfMeeting(a, byId).localeCompare(dateOfMeeting(b, byId)))
    .slice(0, 4)
  return (
    <div className="home-view">
      <section className="home-hero">
        <div className="hero-art" />
        <div className="hero-text">
          <div className="date-label">
            {when(today(), { weekday: 'long', day: 'numeric', month: 'long' })}
          </div>
          <h1>
            {greeting}
            {name && name !== 'Me' ? ', ' + name : ''}
          </h1>
          <div className="row-actions">
            <Btn icon={Plus} size={16} className="ink" onClick={() => create()}>
              New page
            </Btn>
            <Btn icon={Database} size={15} className="glass" onClick={() => act('database')}>
              New database
            </Btn>
          </div>
        </div>
      </section>
      <Recent />
      <TaskList compact />
      <section className="upcoming">
        <div className="section-head">
          <button className="section-caption" onClick={() => nav('calendar')}>
            <CalendarDays size={16} />
            Upcoming
            <ChevronRight size={14} />
          </button>
          <div className="spacer" />
          <Btn className="subtle" icon={Plus} size={15} onClick={() => act('newEvent')}>
            New event
          </Btn>
        </div>
        {upcoming.length ? (
          upcoming.map((p) => (
            <PageLink
              key={p.id}
              id={p.id}
              hint={<span className="muted">{when(dateOfMeeting(p, byId))}</span>}
            />
          ))
        ) : (
          <div className="empty-compact">
            No upcoming meetings or events.
            <button className="text-link" onClick={() => nav('calendar')}>
              Open calendar
            </button>
          </div>
        )}
      </section>
    </div>
  )
}
function AllPages() {
  const { pages, byId, where, act, nav, index, overlay } = useApp()
  const [source, filter] = useState('*')
  const info = (p: Summary) => meetingInfo(p, byId.get(p.parent || '')?.db)
  const [q, setQ] = useState(''),
    [count, setCount] = useState(100)
  const bin = where === 'trash',
    meetings = where === 'meetings'
  const selected = (
    bin ? index.pages.filter((p) => p.trashed && (!p.parent || !byId.get(p.parent)?.trashed)) : pages
  )
    .filter(
      (p) =>
        (!meetings ||
          ((p.kind === 'meeting' || p.meeting) &&
            !p.template &&
            (source === '*' || (source ? p.parent === source : p.kind === 'meeting')))) &&
        (p.title + (meetings ? ' ' + info(p).participants.join(' ') + ' ' + info(p).date : ''))
          .toLowerCase()
          .includes(q.toLowerCase()),
    )
    .sort((a, b) =>
      meetings
        ? (info(b).date || b.updated).localeCompare(info(a).date || a.updated)
        : b.updated.localeCompare(a.updated),
    )
  return (
    <>
      {meetings && (
        <div className="meeting-filters">
          <MeetingDestination label="Filter meeting notes" all value={source} onChange={filter} />
          <Btn icon={Database} onClick={() => overlay({ type: 'meetingSettings' })}>
            Meeting databases
          </Btn>
        </div>
      )}
      <div className={'section-head ' + (meetings ? 'meeting-list-head' : '')}>
        <div className="input-icon">
          <Search size={16} />
          <input
            placeholder={
              bin ? 'Search the bin…' : meetings ? 'Title, date or participant…' : 'Filter by title…'
            }
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <div className="spacer" />
        <small>{selected.length} items</small>
        {meetings && <ImportRecording />}
        {!bin && (
          <Btn
            icon={Plus}
            className="primary"
            onClick={() =>
              meetings && source !== '*'
                ? overlay({ type: 'newMeeting', id: source, detail: { standalone: !source } })
                : act(meetings ? 'newMeeting' : 'new')
            }
          >
            {meetings ? 'New meeting note' : 'New page'}
          </Btn>
        )}
      </div>
      {selected.slice(0, count).map((p) => (
        <div className="page-list-line" key={p.id}>
          <IconOf p={p} size={18} />
          <button className="left grow truncate" disabled={bin} onClick={() => nav(p.id)}>
            {p.title || 'Untitled'}
            <small className="truncate">
              {meetings && info(p).date
                ? when(info(p).date, { day: 'numeric', month: 'short', year: 'numeric' }) + ' · '
                : ''}
              {meetings && info(p).participants.length ? info(p).participants.join(', ') + ' · ' : ''}
              {pathFor(p, byId)
                .map((r) => r.title)
                .join(' / ') || 'Private'}
            </small>
          </button>
          <span className="muted">{ago(p.updated)}</span>
          {bin && (
            <Btn icon={RotateCcw} size={14} onClick={() => act('restore', p.id)}>
              Restore
            </Btn>
          )}
        </div>
      ))}
      {count < selected.length && <Btn onClick={() => setCount((n) => n + 100)}>Load more</Btn>}
      {!selected.length && (
        <Empty
          icon={bin ? Trash2 : meetings ? Mic : FileStack}
          title={bin ? 'Your bin is empty' : meetings ? 'No meeting notes yet' : 'No pages found'}
        >
          {meetings ? 'Capture an agenda, decisions and action points.' : ''}
        </Empty>
      )}
    </>
  )
}
function InboxView() {
  const [alerts, updateAlerts] = useState<{ enabled: boolean; supported: boolean }>()
  useEffect(() => {
    run('reminderAlerts').then(updateAlerts)
  }, [])
  const { index, pages, byId, nav, prefs, update, setPanel, refresh } = useApp()
  const [all, set] = useState(false)
  const comments = index.comments
    .filter(
      (c) =>
        !byId.get(c.page)?.trashed &&
        (all || (!c.resolved && c.time > index.prefs.readAt && c.author !== index.prefs.user)),
    )
    .reverse()
  const reviews = pages.filter(reviewDue)
  const reminders = useReminders(pages, all)
  return (
    <>
      <div className="section-head">
        <Btn className={!all ? 'open' : ''} onClick={() => set(false)}>
          Unread
        </Btn>
        <Btn className={all ? 'open' : ''} onClick={() => set(true)}>
          All
        </Btn>
        <span className="spacer" />
        {alerts?.supported && (
          <label title="While Folio is open. No page titles appear in notifications.">
            <input
              type="checkbox"
              checked={alerts.enabled}
              onChange={async (e) => updateAlerts(await run('reminderAlerts', { enable: e.target.checked }))}
            />{' '}
            Desktop reminders
          </label>
        )}
        <Btn onClick={() => prefs({ readAt: new Date().toISOString() })} icon={Check}>
          Mark comments read
        </Btn>
      </div>
      {reviews.map((p) => (
        <div key={'review-' + p.id} className="page-list-line">
          <History size={18} />
          <button className="grow left" onClick={() => nav(p.id)}>
            {p.title || 'Untitled'}
            <small>Review due · {reviewOwner(p, index.prefs.user)}</small>
          </button>
          <ReviewStatus p={p} />
        </div>
      ))}
      {reminders.map(({ page: p, time, mark }) => (
        <div className="page-list-line" key={JSON.stringify([p.id, mark?.block, mark?.ordinal])}>
          <Clock size={18} />
          <button
            className="grow left"
            onClick={() => nav(mark ? linkedUrl(p.id, undefined, mark.block) : p.id)}
          >
            {p.title || 'Untitled'}
            <small>
              {mark ? 'Date mention · ' + mark.label : 'Reminder'} · {new Date(time).toLocaleString('en-GB')}
            </small>
          </button>
          <Btn
            disabled={p.locked}
            onClick={async () => {
              if (!mark) {
                await update(p.id, { reminder: null }, p.rev)
                return
              }
              await run('updateDate', { id: p.id, rev: p.rev, edit: { at: mark, alert: null } })
              await refresh()
            }}
          >
            Dismiss
          </Btn>
        </div>
      ))}
      {comments.map((c) => (
        <div className="page-list-line" key={c.id}>
          <MessageSquare size={18} />
          <button
            className="grow left"
            onClick={async () => {
              await nav(c.page)
              setPanel('comments')
            }}
          >
            {c.author} on {byId.get(c.page)?.title}
            <small>{c.text}</small>
          </button>
          <span className="muted">{ago(c.time)}</span>
        </div>
      ))}
      {!comments.length && !reminders.length && !reviews.length && (
        <Empty icon={Inbox} title="You’re all caught up">
          Page comments, reviews and reminders appear here.
        </Empty>
      )}
    </>
  )
}
function Guide() {
  const { act } = useApp()
  return (
    <div className="guide">
      <h2>Make a page</h2>
      <p>
        Press ⌘ N and give your page a title. Press Return to start writing. Type / for blocks, @ to link a
        page or select text to format it. Drag the handle next to a block to move it. Use the star to keep a
        page in your favourites.
      </p>
      <h2>Track a project</h2>
      <p>
        Open Templates and pick Project tracker. Every row opens as a page. Switch to Board to drag work
        between stages or Calendar to reschedule it. Add properties and views with the + buttons. Filters,
        sorting and grouping belong to the selected view.
      </p>
      <h2>Work with Codex and Glimmer</h2>
      <p>
        Tell Codex to use Folio, for example “Use Folio to find my open tasks and draft a weekly plan.” Copy a
        page link from the ••• menu when you need to identify an exact page. Codex can read or write the same
        local database even when Folio is closed.
      </p>
      <p>
        Press ⌘ J for Glimmer on this Mac. Choose a page or workspace search for context. Answers stay in the
        panel until you choose to save them. Review model output before acting on it.
      </p>
      <h2>Keep your work safe</h2>
      <p>
        Folio saves automatically. Find earlier versions under ••• → Version history. The bin keeps deleted
        pages, including their children. Import adds copies. Settings lets you create a complete ZIP backup.
        Keep a copy on a separate, protected drive.
      </p>
      <p>
        Changes in Folio stay on this Mac. Original Notion pages, online discussions, remote calendars and
        third-party websites are separate. Local reminders appear in Inbox.
      </p>
      <Btn icon={LayoutTemplate} className="border" onClick={() => act('templates')}>
        Browse templates
      </Btn>
    </div>
  )
}
export function Dashboard() {
  const { where, pages, overlay, act, refresh, toast } = useApp()
  const [marked, include] = useState(false)
  if (where === 'home') return <HomeView />
  const events = where === 'calendar' ? calendarItems(pages, marked) : []
  const takeCalendar = async () => {
    const result = await run('importCalendar')
    if (!result) return
    await refresh()
    toast(
      result.count
        ? 'Added ' +
            result.count +
            ' events' +
            (result.bounded ? ' · repeated dates expanded for two years' : '')
        : 'These events are already in Folio',
    )
  }
  return (
    <div className={'dashboard ' + (where === 'calendar' ? 'wide' : '')}>
      <div className="dash-head">
        <h1>{navName[where]}</h1>
        {where === 'calendar' && (
          <div className="row-actions">
            <Btn label="Import calendar" onClick={takeCalendar}>
              Import .ics
            </Btn>
            <Btn
              label="Export events and meetings"
              onClick={async () => {
                if (await run('export', { format: 'ics' })) toast('Events and meetings exported')
              }}
            >
              Export .ics
            </Btn>
            <Btn className="primary" icon={Plus} onClick={() => act('newEvent')}>
              New event
            </Btn>
          </div>
        )}
      </div>
      {where === 'tasks' ? (
        <Tasks />
      ) : where === 'files' ? (
        <FileList />
      ) : where === 'calendar' ? (
        <CalendarView
          events={events}
          marks={{ marked, include }}
          add={(date) => overlay({ type: 'newEvent', query: date })}
        />
      ) : where === 'inbox' ? (
        <InboxView />
      ) : where === 'guide' ? (
        <Guide />
      ) : (
        <AllPages />
      )}
    </div>
  )
}
