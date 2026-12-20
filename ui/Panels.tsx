import { UpdatePanel } from './UpdatePanel'
import { DateMention } from './DateMentions'
import { PageProperties } from './Properties'
import { PanelRight as PropertiesPanel } from 'lucide-react'
import { SkillSettings, SkillPicker, SkillChoice } from './Skills'
import { ArtPicker } from './Appearance'
import { ReviewDialog, WikiDirectory } from './Wiki'
import { reviewStates, reviewState, reviewLabels } from '../core/wiki'
import { BadgeCheck } from 'lucide-react'
import { locateComment } from './Annotations'
import { useEffect, useState, useRef } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  BookOpen,
  Mic,
  Check,
  ChevronLeft,
  Clock3,
  Copy,
  Download,
  FilePlus2,
  FolderOpen,
  HardDrive,
  History,
  LoaderCircle,
  MessageSquare,
  Paperclip,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Square,
  SlidersHorizontal,
  TableOfContents,
  Upload,
  X,
} from 'lucide-react'
import { compareVersions, versionText } from '../core/history'
import {
  makeView,
  newDatabase,
  pageUrl,
  linkedUrl,
  stringValue,
  today,
  type Comment,
  type Page,
  type PageInput,
  type SearchHit,
  type SearchOptions,
  type Summary,
} from '../core/types'
import {
  Btn,
  Empty,
  FieldLabel,
  IconOf,
  Input,
  Modal,
  Row,
  ago,
  coverUrl,
  pathFor,
  run,
  useApp,
  type Overlay,
} from './common'
import { Outline } from './Editor'
const examples = [
  {
    title: 'Project tracker',
    icon: '🎯',
    description: 'Tasks, owners, priorities, milestones and delivery dates.',
    db: true,
    cover: 'summit',
  },
  {
    title: 'Meeting notes',
    icon: '📝',
    description: 'An agenda, key decisions and actions with owners.',
    cover: 'studio',
    content: '## Agenda\n\n- \n\n## Notes\n\n## Decisions\n\n## Actions\n\n- [ ] Assign the next step',
  },
  {
    title: 'Project brief',
    icon: '🧭',
    description: 'Outline the problem, approach and definition of success.',
    cover: 'coast',
    content:
      '## Goal\n\nWhat should change, and for whom?\n\n## Scope\n\n- \n\n## Success measures\n\n- [ ] \n\n## Milestones\n\n| Milestone | Owner | Target date |\n| --- | --- | --- |\n| Discovery | | |\n| Delivery | | |\n\n## Risks',
  },
  {
    title: 'Handover',
    icon: '🤝',
    description: 'Capture progress, blockers, decisions and links.',
    cover: 'forest',
    content:
      '## Current position\n\n## Verified results\n\n- \n\n## Open questions\n\n## Next actions\n\n- [ ] \n\n## Evidence and links',
  },
  {
    title: 'Evidence log',
    icon: '🧪',
    description: 'Record checks, findings, attachments and outcomes.',
    db: true,
    cover: 'waves',
  },
  {
    title: 'Weekly plan',
    icon: '📆',
    description: 'Set priorities and capture a review at the end of the week.',
    cover: 'dunes',
    content:
      '## Three priorities\n\n- [ ] \n- [ ] \n- [ ] \n\n## Schedule\n\n### Monday\n\n### Tuesday\n\n### Wednesday\n\n### Thursday\n\n### Friday\n\n## Weekly review\n\nWhat worked? What needs to change?',
  },
  {
    title: 'Reading list',
    icon: '📚',
    description: 'Collect articles, books and notes for later.',
    db: true,
    cover: 'orchard',
  },
  {
    title: 'Decision record',
    icon: '⚖️',
    description: 'Keep the evidence, options and reasoning together.',
    cover: 'lunar',
    content:
      '## Decision\n\n## Context\n\n## Options\n\n| Option | Benefit | Cost |\n| --- | --- | --- |\n| A | | |\n| B | | |\n\n## Rationale\n\n## Follow-up\n\n- [ ] Review the outcome',
  },
]
function Templates() {
  const { pages, doc, create, overlay, nav, refresh, update, flush, reload } = useApp()
  const choose = async (e: (typeof examples)[number]) => {
    const db = e.db ? newDatabase(e.title === 'Project tracker') : undefined
    if (db && e.title === 'Evidence log') {
      db.title = 'Check'
      db.fields = [
        { name: 'Result', type: 'select', options: ['Passed', 'Failed', 'Blocked', 'To verify'] },
        { name: 'Date', type: 'date' },
        { name: 'Evidence', type: 'files' },
        { name: 'Notes', type: 'text' },
        { name: 'Owner', type: 'person' },
      ]
      db.views = [makeView('table', db.fields), makeView('board', db.fields), makeView('chart', db.fields)]
    }
    if (db && e.title === 'Reading list') {
      db.title = 'Title'
      db.fields = [
        { name: 'Stage', type: 'select', options: ['To read', 'Reading', 'Read'] },
        { name: 'Link', type: 'url' },
        { name: 'Rating', type: 'number' },
      ]
      db.views = [makeView('gallery', db.fields), makeView('table', db.fields)]
    }
    const data: PageInput = {
      title: e.title,
      icon: e.icon,
      cover: e.cover,
      kind: e.db ? 'database' : e.title === 'Meeting notes' ? 'meeting' : 'page',
      markdown: e.content,
      db,
      props: e.title === 'Meeting notes' ? { Date: today(), Participants: [] } : {},
    }
    if (doc && !doc.db && !doc.title && !doc.blocks.length && !doc.locked && !e.db && doc.kind === 'page') {
      const blocks = await run('parse', { markdown: e.content })
      await update(doc.id, { blocks, title: e.title, icon: e.icon, cover: e.cover })
      overlay(null)
      await refresh()
      await reload()
    } else {
      await create(data)
      overlay(null)
    }
  }
  return (
    <Modal title="Templates" width={720} close={() => overlay(null)}>
      {!!pages.filter((p) => p.template).length && (
        <>
          <h3>Your templates</h3>
          {pages
            .filter((p) => p.template)
            .map((p) => (
              <Row
                key={p.id}
                hint={<Plus size={15} />}
                onClick={async () => {
                  await flush()
                  const parent = pages.find((r) => r.id === p.parent && r.db)
                  const copy =
                    parent && p.kind === 'row'
                      ? await create(
                          {
                            parent: parent.id,
                            fromTemplate: { expected: parent.rev, template: p.id, templateRevision: p.rev },
                          },
                          false,
                        )
                      : await run('duplicate', { id: p.id, title: p.title })
                  await refresh()
                  await nav(copy.id)
                }}
              >
                <IconOf p={p} /> {p.title}
              </Row>
            ))}
          <hr />
        </>
      )}
      <div className="templates">
        {examples.map((e) => (
          <button key={e.title} onClick={() => choose(e)}>
            <div style={{ backgroundImage: 'url("' + coverUrl(e.cover) + '")' }} />
            <b>
              {e.icon} {e.title}
            </b>
            <span>{e.description}</span>
          </button>
        ))}
      </div>
    </Modal>
  )
}
function SearchPanel({ m }: { m: Overlay }) {
  const { byId, index, pages, nav, overlay, create } = useApp()
  const [q, set] = useState(m.query || ''),
    [hits, results] = useState<SearchHit[]>([]),
    [i, select] = useState(0),
    [kind, filter] = useState('')
  const [busy, working] = useState(false)
  const picker = m.type === 'picker'
  const [refine, showFilters] = useState(false)
  const [scope, within] = useState('')
  const [options, change] = useState<SearchOptions>({})
  const [visible, more] = useState(70)
  const [next, stillMore] = useState(false)
  const patch = (o: SearchOptions) => change({ ...options, ...o })
  const filtered =
    !!scope || Object.entries(options).some(([k, v]) => v && !(k === 'order' && v === 'relevance'))
  const searching = !!q || !!kind || filtered
  const parents = new Set(pages.map((p) => p.parent).filter(Boolean))
  const containers = pages
    .filter((p) => parents.has(p.id) || p.db)
    .sort((a, b) => a.title.localeCompare(b.title, 'en-GB'))
  const authors = [...new Set(pages.flatMap((p) => [p.createdBy, p.updatedBy]).filter(Boolean))].sort()
  useEffect(() => {
    more(70)
  }, [q, kind, scope, options])
  useEffect(() => {
    let active = true
    select(0)
    if (!searching) {
      results([])
      stillMore(false)
      working(false)
      return
    }
    working(true)
    const t = setTimeout(async () => {
      const rows = await run<SearchHit[]>('search', {
        query: q,
        kind: kind || undefined,
        parent: scope || undefined,
        options,
        limit: picker ? 5000 : visible + 1,
      })
      if (active) {
        results(rows)
        stillMore(rows.length > visible)
        working(false)
      }
    }, 80)
    return () => {
      active = false
      clearTimeout(t)
    }
  }, [q, kind, options, scope, visible, searching, picker])
  const recents = [...new Set([...index.prefs.recent, ...pages.filter((p) => !p.parent).map((p) => p.id)])]
  const defaultList = picker
    ? pages.filter((p) => p.kind !== 'row')
    : recents.map((id) => byId.get(id)).filter((p): p is Summary => !!p && !p.trashed)
  const candidates = (searching ? hits : defaultList).filter(
    (r) => !m.filter || (byId.has(r.id) && m.filter(byId.get(r.id)!)),
  )
  const list = candidates.slice(0, visible)
  const open = (id: string, tab: boolean | 'window' = false) => {
    overlay(null)
    const hit = hits.find((h) => h.id === id)
    if (m.select) m.select(id)
    else void nav(hit?.view || hit?.block ? linkedUrl(id, hit.view, hit.block) : id, tab)
  }
  useEffect(() => {
    document.querySelector('.result.highlight')?.scrollIntoView({ block: 'nearest' })
  }, [i])
  return (
    <Modal
      close={() => overlay(null)}
      width={680}
      className="search-modal"
      title={picker ? m.title : undefined}
    >
      <div className="search-box">
        <Search size={20} />
        <input
          aria-label="Search workspace"
          autoFocus
          placeholder={picker ? 'Find a page…' : 'Search pages, tasks and notes…'}
          value={q}
          onChange={(e) => set(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              select((i + 1) % (list.length || 1))
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault()
              select((i - 1 + list.length) % (list.length || 1))
            }
            if (e.key === 'Enter' && !busy && list[i])
              open(list[i].id, e.altKey && e.shiftKey ? 'window' : e.metaKey)
          }}
        />
        {busy ? <LoaderCircle className="spin" size={17} /> : <kbd>esc</kbd>}
      </div>
      {!picker && (
        <div className="search-tabs">
          {['', 'page', 'database', 'row', 'meeting', 'event'].map((k) => (
            <button key={k} className={k === kind ? 'current' : ''} onClick={() => filter(k)}>
              {k === 'row' ? 'Database rows' : k ? k[0].toUpperCase() + k.slice(1) + 's' : 'All'}
            </button>
          ))}
          <span className="spacer" />
          <Btn
            icon={SlidersHorizontal}
            size={14}
            className={refine || filtered ? 'current' : ''}
            onClick={() => showFilters(!refine)}
          >
            Filters{filtered ? ' •' : ''}
          </Btn>
        </div>
      )}
      {!picker && refine && (
        <div className="search-options">
          <label>
            In
            <select aria-label="Search location" value={scope} onChange={(e) => within(e.target.value)}>
              <option value="">All pages</option>
              {containers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title || 'Untitled'}
                </option>
              ))}
            </select>
          </label>
          <label>
            Created or edited by
            <select value={options.author ?? ''} onChange={(e) => patch({ author: e.target.value })}>
              <option value="">Anyone</option>
              {authors.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
          <label>
            Order
            <select
              value={options.order ?? 'relevance'}
              onChange={(e) => patch({ order: e.target.value as SearchOptions['order'] })}
            >
              <option value="relevance">Best matches</option>
              <option value="updated">Last edited</option>
              <option value="created">Newest first</option>
              <option value="title">Title A–Z</option>
            </select>
          </label>
          <label>
            Contains
            <select
              aria-label="Search contains"
              value={options.contains ?? ''}
              onChange={(e) =>
                patch({ contains: (e.target.value || undefined) as SearchOptions['contains'] })
              }
            >
              <option value="">Any content</option>
              <option value="attachment">Attachments</option>
              <option value="comment">Comments</option>
              <option value="checklist">Checklists</option>
            </select>
          </label>
          <label>
            Verification
            <select
              aria-label="Search verification"
              value={options.verification ?? ''}
              onChange={(e) =>
                patch({ verification: (e.target.value || undefined) as SearchOptions['verification'] })
              }
            >
              <option value="">Any status</option>
              {reviewStates.map((s) => (
                <option key={s} value={s}>
                  {reviewLabels[s]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Edited on or after
            <input
              type="date"
              value={options.after || ''}
              onChange={(e) => patch({ after: e.target.value })}
            />
          </label>
          <label>
            Edited before
            <input
              type="date"
              value={options.before || ''}
              onChange={(e) => patch({ before: e.target.value })}
            />
          </label>
          <div>
            <label>
              <input
                type="checkbox"
                checked={!!options.titleOnly}
                onChange={(e) => patch({ titleOnly: e.target.checked })}
              />{' '}
              Titles only
            </label>
            <label>
              <input
                type="checkbox"
                checked={!!options.favourite}
                onChange={(e) => patch({ favourite: e.target.checked })}
              />{' '}
              Favourites
            </label>
            <span className="spacer" />
            <Btn
              onClick={() => {
                within('')
                change({})
                filter('')
              }}
            >
              Clear filters
            </Btn>
          </div>
        </div>
      )}
      <div className="results">
        {m.detail?.root && (
          <Row icon={FolderOpen} onClick={() => open('')}>
            Workspace root
          </Row>
        )}
        <div className="menu-caption">
          {searching ? 'Results' : picker ? 'Pages' : 'Recently visited and private pages'}
        </div>
        {list.map((r, n) => (
          <button
            key={r.id}
            className={'result ' + (i === n ? 'highlight' : '')}
            onMouseMove={() => select(n)}
            onClick={(e) => open(r.id, e.altKey && e.shiftKey ? 'window' : e.metaKey)}
          >
            <IconOf p={r} size={20} />
            <span className="grow">
              <b className="truncate">
                {r.title || 'Untitled'}
                {reviewState(byId.get(r.id)) === 'verified' && (
                  <BadgeCheck className="verified-badge" aria-label="Verified" size={14} />
                )}
              </b>
              <small className="truncate">
                {pathFor(byId.get(r.id), byId)
                  .map((a) => a.title)
                  .join(' / ') || 'Private'}
                {q && r.preview ? ' · ' + r.preview : ''}
              </small>
            </span>
            <small>{ago(r.updated)}</small>
          </button>
        ))}
        {(candidates.length > visible || (!picker && next && visible < 4999)) && (
          <Btn onClick={() => more((n) => n + 70)}>Show more results</Btn>
        )}
        {!list.length && !busy && (
          <Empty icon={Search} title="No matches">
            {!picker && (
              <Btn onClick={() => create({ title: q })} icon={Plus}>
                Create a page
              </Btn>
            )}
          </Empty>
        )}
      </div>
      <div className="search-help">
        <kbd>↑ ↓</kbd> Navigate <kbd>↵</kbd> Open{' '}
        {!picker && (
          <>
            <kbd>⌘ ↵</kbd> Open in a new tab
          </>
        )}
      </div>
    </Modal>
  )
}
import { MeetingDestination, MeetingSettings } from './Meetings'
import { NewFolder, FileDestination, AttachmentPicker } from './FileFolders'
function TimeModal({ m }: { m: Overlay }) {
  const { index, create, byId, overlay, update, toast, pages, nav, refresh } = useApp(),
    p = byId.get(m.id || '')
  const reminder = m.type === 'reminder',
    meeting = m.type === 'newMeeting'
  const [destination, fileIn] = useState(
    m.detail?.standalone ? '' : p?.db?.meetings ? p.id : index.prefs.meetingDatabase || '',
  )
  const eventDate = meeting && p?.kind === 'event' ? stringValue(p.props.Date) : ''
  const [date, set] = useState(
    eventDate
      ? eventDate.slice(0, 16) + (eventDate.length === 10 ? 'T09:00' : '')
      : p?.reminder
        ? new Date(new Date(p.reminder).valueOf() - new Date().getTimezoneOffset() * 60000)
            .toISOString()
            .slice(0, 16)
        : (m.query || today()) + 'T09:00',
  )
  const [title, name] = useState(meeting && p?.kind === 'event' ? p.title : ''),
    [detail, extra] = useState(''),
    [end, until] = useState('')
  const [repeat, frequency] = useState('once'),
    [count, number] = useState(6),
    [event, relate] = useState(p?.kind === 'event' ? p.id : '')
  const options = meeting
    ? pages
        .filter((r) => r.kind === 'event')
        .sort((a, b) => stringValue(b.props.Date).localeCompare(stringValue(a.props.Date)))
    : []
  const save = async () => {
    if (reminder && p) {
      await update(p.id, { reminder: new Date(date).toISOString() })
      toast('Reminder added to your local inbox')
    } else if (meeting)
      await create({
        title,
        kind: 'meeting',
        parent: destination || null,
        databaseRevision: destination ? byId.get(destination)?.rev : undefined,
        icon: '🎙️',
        props: {
          Date: date,
          Participants: detail
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        },
        links: event ? [{ id: event }] : [],
        markdown: '## Agenda\n\n## Notes\n\n## Decisions\n\n## Actions\n\n- [ ] Follow up',
      })
    else {
      const created = await run<Page[]>('createEvents', { title, date, end, location: detail, repeat, count })
      await refresh()
      await nav(created[0].id)
      if (created.length > 1) toast('Created ' + created.length + ' independent events')
    }
    overlay(null)
  }
  return (
    <Modal
      title={reminder ? 'Remind me' : meeting ? 'New meeting note' : 'New event'}
      close={() => overlay(null)}
      footer={
        <>
          {reminder && p?.reminder && (
            <Btn
              className="danger"
              onClick={async () => {
                await update(p.id, { reminder: null })
                overlay(null)
              }}
            >
              Remove reminder
            </Btn>
          )}
          <span className="spacer" />
          <Btn className="primary" disabled={!date || (!reminder && !title.trim())} onClick={save}>
            {reminder ? 'Set reminder' : 'Create'}
          </Btn>
        </>
      }
    >
      {!reminder && (
        <FieldLabel label="Title">
          <input
            autoFocus
            value={title}
            placeholder={meeting ? 'Meeting title' : 'Event title'}
            onChange={(e) => name(e.target.value)}
          />
        </FieldLabel>
      )}
      <FieldLabel label="Date and time">
        <input type="datetime-local" value={date} onChange={(e) => set(e.target.value)} />
      </FieldLabel>
      {!meeting && !reminder && (
        <FieldLabel label="Ends">
          <input type="datetime-local" min={date} value={end} onChange={(e) => until(e.target.value)} />
        </FieldLabel>
      )}
      {!meeting && !reminder && (
        <div className="rule">
          <FieldLabel label="Repeat">
            <select value={repeat} onChange={(e) => frequency(e.target.value)}>
              <option value="once">Does not repeat</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
            </select>
          </FieldLabel>
          {repeat !== 'once' && (
            <FieldLabel label="Number of events">
              <input
                type="number"
                min="1"
                max="366"
                value={count}
                onChange={(e) => number(Number(e.target.value))}
              />
            </FieldLabel>
          )}
        </div>
      )}
      {meeting && (
        <FieldLabel label="File meeting in">
          <MeetingDestination value={destination} onChange={fileIn} />
        </FieldLabel>
      )}
      {meeting && !!options.length && (
        <FieldLabel label="Calendar event">
          <select
            value={event}
            onChange={(e) => {
              const row = byId.get(e.target.value)
              relate(e.target.value)
              if (row) {
                const date = stringValue(row.props.Date)
                set(date.length === 10 ? date + 'T09:00' : date.slice(0, 16))
                if (!title) name(row.title)
              }
            }}
          >
            <option value="">No linked event</option>
            {options.map((row) => (
              <option key={row.id} value={row.id}>
                {stringValue(row.props.Date).slice(0, 10)} · {row.title}
              </option>
            ))}
          </select>
        </FieldLabel>
      )}
      {!reminder && (
        <FieldLabel label={meeting ? 'Participants, separated by commas' : 'Location'}>
          <input value={detail} onChange={(e) => extra(e.target.value)} />
        </FieldLabel>
      )}
      <p className="muted">
        {reminder
          ? 'Appears in Folio’s Inbox when due.'
          : repeat === 'once'
            ? 'Saved on this Mac. No invitations will be sent.'
            : 'Creates separate, editable events on this Mac. No invitations will be sent.'}
      </p>
    </Modal>
  )
}
function SettingsPanel() {
  const { index, prefs, overlay, act, toast, pages, flush, refresh, nav } = useApp(),
    config = index.prefs
  const [status, show] = useState(''),
    [backups, count] = useState<{ name: string; size: number }[]>([]),
    [selected, choose] = useState(''),
    [busy, wait] = useState(false)
  useEffect(() => {
    void run('backups').then(count)
  }, [])
  const folder = async (recover = false) => {
    if (busy) return
    wait(true)
    try {
      await flush()
      const result = await run(recover ? 'restoreFolder' : 'backupFolder')
      if (!result) return
      if (recover) {
        await refresh()
        overlay(null)
        if (result.id) await nav(result.id)
        toast('Recovered ' + result.count + ' pages into a separate copy')
      } else show('Verified ' + result.pages + ' pages and ' + result.files + ' files at ' + result.path)
    } catch (e) {
      show((e as Error).message)
    } finally {
      wait(false)
    }
  }
  const restore = async () => {
    if (!selected || busy) return
    wait(true)
    try {
      await flush()
      const result = await run('restoreSnapshot', { name: selected })
      await refresh()
      overlay(null)
      if (result.id) await nav(result.id)
      toast('Recovered ' + result.count + ' pages into a separate copy')
    } catch (e) {
      show((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <Modal title="Settings" close={() => overlay(null)} width={570}>
      <div className="rule">
        <FieldLabel label="Workspace name">
          <Input value={config.name} onCommit={(name) => prefs({ name: name || 'Workspace' })} />
        </FieldLabel>
        <FieldLabel label="Your name">
          <Input value={config.user} onCommit={(user) => prefs({ user: user || 'Me' })} />
        </FieldLabel>
      </div>
      <FieldLabel label="Appearance">
        <select
          value={config.theme}
          onChange={(e) => prefs({ theme: e.target.value as typeof config.theme })}
        >
          <option value="light">Light</option>
          <option value="dark">Dark</option>
          <option value="system">Match macOS</option>
        </select>
      </FieldLabel>
      <FieldLabel label="Open on launch">
        <select value={config.start} onChange={(e) => prefs({ start: e.target.value })}>
          <option value="home">Home</option>
          <option value="last">Last visited page</option>
          <option value="tasks">My tasks</option>
          <option value="calendar">Calendar</option>
        </select>
      </FieldLabel>
      <hr />
      <Btn icon={Download} onClick={() => act('updates')}>
        Check for Updates…
      </Btn>
      <Btn icon={Mic} onClick={() => overlay({ type: 'meetingSettings' })}>
        Meeting databases
      </Btn>
      <Btn icon={BookOpen} onClick={() => overlay({ type: 'wikiDirectory' })}>
        Wikis and page reviews
      </Btn>
      <Btn icon={Sparkles} onClick={() => overlay({ type: 'allSkills' })}>
        Writing skills
      </Btn>
      <h3>Workspace data</h3>
      <p>
        {pages.length.toLocaleString('en-GB')} local pages, including {pages.filter((p) => p.db).length}{' '}
        databases. {backups.length} saved snapshots.
      </p>
      <div className="path">{index.path}</div>
      <div className="row-actions">
        <Btn icon={FolderOpen} onClick={() => run('reveal')}>
          Show in Finder
        </Btn>
        <Btn icon={Upload} onClick={() => act('import')}>
          Import
        </Btn>
        <Btn icon={Download} onClick={() => overlay({ type: 'export' })}>
          Export ZIP
        </Btn>
      </div>
      <div className="row-actions">
        <Btn
          icon={HardDrive}
          onClick={async () => {
            await flush()
            await run('backup')
            count(await run('backups'))
            toast('Snapshot saved to the Backups folder')
          }}
        >
          Take snapshot
        </Btn>
        <Btn
          icon={Check}
          onClick={async () => {
            const r = await run('health')
            show(
              'SQLite check ' +
                r.integrity +
                ' · ' +
                r.files +
                ' attachments · ' +
                r.badFiles.length +
                ' file errors · ' +
                r.orphanPages.length +
                ' orphan pages',
            )
          }}
        >
          Check data
        </Btn>
      </div>
      <div className="row-actions">
        <Btn icon={FolderOpen} disabled={busy} onClick={() => folder()}>
          Back up to folder
        </Btn>
        <Btn icon={RotateCcw} disabled={busy} onClick={() => folder(true)}>
          Recover from folder
        </Btn>
      </div>
      {busy && <p>Checking your files…</p>}
      {status && <p className="path">{status}</p>}
      {!!backups.length && (
        <details className="property-list">
          <summary>Recover a saved snapshot</summary>
          <p>Recovery adds a separate copy under a new page. Your existing pages stay in place.</p>
          <div className="rule">
            <select aria-label="Saved snapshot" value={selected} onChange={(e) => choose(e.target.value)}>
              <option value="">Choose a snapshot</option>
              {backups.map((b) => (
                <option key={b.name} value={b.name}>
                  {b.name.slice(6, 16)} at {b.name.slice(17, 25).replaceAll('-', ':')} UTC ·{' '}
                  {(b.size / 1048576).toFixed(1)} MB
                </option>
              ))}
            </select>
            <Btn className="border" disabled={busy || !selected} onClick={restore}>
              {busy ? 'Recovering…' : 'Recover copy'}
            </Btn>
          </div>
        </details>
      )}
      <p className="muted">
        Snapshots depend on the local Files folder. ZIP and folder backups include your private files and
        history. Choose a protected folder for large workspaces. Recovery adds a separate copy.
      </p>
      <hr />
      <h3>Local AI and Codex</h3>
      <p>
        {index.ai ? 'Glimmer chat is installed.' : 'Glimmer chat was not found.'} Ask uses local inference
        with tools switched off. Codex uses the separate Folio MCP server and its own model settings.
      </p>
      <Row icon={BookOpen} onClick={() => act('guide')}>
        Read the Folio guide
      </Row>
    </Modal>
  )
}
function Export({ m }: { m: Overlay }) {
  const { byId, toast, overlay, flush } = useApp(),
    p = byId.get(m.id || '')
  const [format, choose] = useState(p?.db ? 'csv' : p ? 'md' : 'zip')
  const save = async () => {
    await flush()
    overlay(null)
    await new Promise((r) => setTimeout(r, 100))
    const result = await run('export', { id: p?.id, format })
    if (result)
      toast(
        result.index
          ? 'Offline library saved · ' + result.pages + ' pages · ' + result.files + ' files'
          : 'Export saved',
      )
  }
  return (
    <Modal
      title="Export"
      close={() => overlay(null)}
      footer={
        <Btn className="primary" icon={Download} onClick={save}>
          Export
        </Btn>
      }
    >
      <FieldLabel label="Format">
        <select value={format} onChange={(e) => choose(e.target.value)}>
          {p && !p.db && <option value="md">Markdown · current page</option>}
          {p && (
            <option value="html">
              {p.db ? 'HTML · all rows and properties' : 'HTML · page and attachments'}
            </option>
          )}
          {p?.db && <option value="csv">CSV · all database rows</option>}
          {p && (((p.kind === 'event' || p.kind === 'meeting') && !!p.props.Date) || !!p.meeting) && (
            <option value="ics">iCalendar · current event</option>
          )}
          {p && <option value="pdf">PDF · current view</option>}
          {p && <option value="tree">Offline library · this page and subpages</option>}
          <option value="library">Offline library · active workspace</option>
          <option value="zip">Full workspace · ZIP</option>
        </select>
      </FieldLabel>
      <p className="muted">
        {format === 'library' || format === 'tree'
          ? 'Creates a private folder with searchable pages, all database fields and attachments. Open index.html in your browser. Templates, comments, the bin and previous versions are excluded.'
          : format === 'zip'
            ? 'Includes pages, rows, files, comments, the bin and history. Import this ZIP into Folio to recover a copy.'
            : format === 'html'
              ? 'Self-contained HTML works offline. Attached files are included. Links to other pages open in Folio.'
              : 'Use a full workspace ZIP to keep all files, property types and page links.'}
      </p>
    </Modal>
  )
}
import { ClipEditor, ClipSetup, PendingClips } from './Clips'
export function Overlays({ m }: { m: Overlay }) {
  const { overlay } = useApp()
  switch (m.type) {
    case 'dateMention':
      return <DateMention detail={m.detail} />
    case 'reviewClip':
    case 'clipboardClip':
      return <ClipEditor ticket={m.id} key={m.id ?? 'paste'} />
    case 'skills':
      return <SkillPicker />
    case 'allSkills':
      return <SkillPicker all />
    case 'skillSettings':
      return <SkillSettings id={m.id!} />
    case 'review':
      return <ReviewDialog id={m.id!} />
    case 'wikiDirectory':
      return <WikiDirectory />
    case 'pendingClips':
      return <PendingClips />
    case 'clipSetup':
      return <ClipSetup />
    case 'search':
    case 'picker':
      return <SearchPanel m={m} />
    case 'templates':
      return <Templates />
    case 'icon':
    case 'cover':
      return <ArtPicker m={m} />
    case 'reminder':
    case 'newEvent':
    case 'newMeeting':
      return <TimeModal m={m} />
    case 'updates':
      return <UpdatePanel />
    case 'settings':
      return <SettingsPanel />
    case 'export':
      return <Export m={m} />
    case 'newFolder':
      return <NewFolder parent={m.id} files={m.detail?.files} />
    case 'fileDestination':
      return <FileDestination {...m.detail} />
    case 'pickerAttachments':
      return <AttachmentPicker {...m.detail} />
    case 'meetingSettings':
      return <MeetingSettings id={m.id} />
    case 'shortcuts':
      return (
        <Modal title="Keyboard shortcuts" close={() => overlay(null)}>
          {Object.entries({
            'Search workspace': '⌘ K',
            'New page': '⌘ N',
            'New window': '⌘ ⇧ N',
            'Page in a new window': '⌥ ⇧ click',
            'New database': '⌘ ⌥ N',
            'New tab': '⌘ T',
            'Close tab': '⌘ W',
            Home: '⌘ ⇧ H',
            'Toggle sidebar': '⌘ \\',
            'Back or forward': '⌘ [  /  ⌘ ]',
            'Ask Glimmer': '⌘ J',
            'Find in page': '⌘ F',
            'Copy link to block': '⌘ ⌥ C',
            'Clip from clipboard': '⌘ ⌥ V',
            'Add a comment': '⌘ ⇧ M',
            Settings: '⌘ ,',
            'Insert a block': '/',
            'Mention a page': '@',
            'Bold, italic, underline': '⌘ B  /  I  /  U',
            'Indent or outdent': 'Tab  /  ⇧ Tab',
          }).map(([name, key]) => (
            <div className="shortcuts" key={key}>
              {name}
              <kbd>{key}</kbd>
            </div>
          ))}
        </Modal>
      )
    default:
      return null
  }
}
function Comments({ p }: { p: Page }) {
  const { index, refresh, quote, quoteBlock, reload, flush, toast } = useApp()
  const entry = useRef<HTMLTextAreaElement>(null)
  const [block, anchor] = useState(quoteBlock.current)
  const [editing, edit] = useState(''),
    [edited, typeEdit] = useState('')
  const comments = index.comments.filter((c) => c.page === p.id)
  const [body, set] = useState(''),
    [selection, select] = useState(quote.current),
    [reply, to] = useState<Comment | null>(null),
    [resolved, show] = useState(false)
  const [suggest, suggesting] = useState(false),
    [replacement, replace] = useState('')
  useEffect(() => {
    const focus = (event: Event) => {
      const id = (event as CustomEvent).detail
      if (!id) {
        to(null)
        select(quote.current)
        anchor(quoteBlock.current)
        suggesting(false)
        replace('')
        entry.current?.focus()
        return
      }
      show(false)
      requestAnimationFrame(() => {
        const el = document.querySelector<HTMLElement>('.thread[data-thread="' + CSS.escape(id) + '"]')
        if (!el) return
        el.scrollIntoView({ block: 'nearest' })
        el.classList.add('active-thread')
        setTimeout(() => el.classList.remove('active-thread'), 2200)
      })
    }
    window.addEventListener('folio-thread', focus)
    return () => window.removeEventListener('folio-thread', focus)
  }, [])
  const [busy, working] = useState(false)
  const send = async () => {
    if (!body.trim() || busy || (selection && suggest && !replacement.trim())) return
    working(true)
    try {
      await flush()
      await run('comment', {
        page: p.id,
        text: body,
        quote: selection,
        parent: reply?.id,
        block: reply ? undefined : block || undefined,
        suggestion: selection && suggest ? replacement : undefined,
      })
      await refresh()
      set('')
      to(null)
      select('')
      quote.current = ''
      quoteBlock.current = ''
      anchor('')
      replace('')
      suggesting(false)
    } catch (e) {
      toast((e as Error).message)
    } finally {
      working(false)
    }
  }
  const change = async (c: Comment, patch: any) => {
    await flush()
    await run('changeComment', { id: c.id, patch })
    if (patch.accepted) await reload()
    else await refresh()
  }
  const note = (c: Comment) => (
    <div className="note" key={c.id}>
      <div className="note-header">
        <span className="avatar">{c.author[0]?.toUpperCase()}</span>
        <b>{c.author}</b>
        <small>{ago(c.time)}</small>
        <span className="spacer" />
        <Btn
          label="Edit comment"
          size={14}
          icon={Pencil}
          onClick={() => {
            edit(c.id)
            typeEdit(c.text)
          }}
        />
        {!c.parent && (
          <Btn
            label={c.resolved ? 'Reopen' : 'Resolve'}
            icon={c.resolved ? RotateCcw : Check}
            onClick={() => change(c, { resolved: !c.resolved })}
          />
        )}
      </div>
      {c.block ? (
        <button
          className="jump-comment"
          title="Show in page"
          onClick={() => {
            if (!locateComment(p.id, c.block!)) toast('This block has moved or is unavailable.')
          }}
        >
          {c.quote || 'Show block'} <ArrowUpRight size={13} />
        </button>
      ) : (
        c.quote && <blockquote>{c.quote}</blockquote>
      )}
      {editing === c.id ? (
        <div className="comment-edit">
          <textarea
            aria-label="Comment text"
            autoFocus
            rows={3}
            value={edited}
            onChange={(e) => typeEdit(e.target.value)}
          />
          <div className="row-actions">
            <Btn onClick={() => edit('')}>Cancel</Btn>
            <Btn
              disabled={!edited.trim()}
              className="primary"
              onClick={async () => {
                await change(c, { text: edited })
                edit('')
              }}
            >
              Save edit
            </Btn>
          </div>
        </div>
      ) : (
        <p>{c.text}</p>
      )}
      {c.suggestion && (
        <div className="suggestion">
          {c.suggestion}
          {c.accepted && <small> · Applied</small>}
          {!c.resolved && !c.accepted && (
            <Btn onClick={() => change(c, { accepted: true })} icon={Check}>
              Apply
            </Btn>
          )}
        </div>
      )}
      <div className="note-actions">
        {!c.parent && !c.resolved && (
          <Btn
            onClick={() => {
              to(c)
              select('')
              anchor('')
              suggesting(false)
              entry.current?.focus()
            }}
          >
            Reply
          </Btn>
        )}
        {['👍', '❤️', '👀'].map((r) => (
          <button
            key={r}
            className={c.reactions?.includes(r) ? 'chosen' : ''}
            onClick={() =>
              change(c, {
                reactions: c.reactions?.includes(r)
                  ? c.reactions.filter((s) => s !== r)
                  : [...(c.reactions ?? []), r],
              })
            }
          >
            {r}
          </button>
        ))}
      </div>
    </div>
  )
  const visible = comments.filter((c) => !c.parent && c.resolved === resolved)
  return (
    <>
      <div className="row-actions">
        <Btn className={!resolved ? 'open' : ''} onClick={() => show(false)}>
          Open
        </Btn>
        <Btn className={resolved ? 'open' : ''} onClick={() => show(true)}>
          Resolved
        </Btn>
      </div>
      <div className="panel-scroll">
        {!visible.length && (
          <Empty icon={MessageSquare} title={resolved ? 'No resolved comments' : 'No open comments'}>
            {!resolved && 'Select text before opening comments to quote it.'}
          </Empty>
        )}
        {visible.map((c) => (
          <div className="thread" key={c.id} data-thread={c.id}>
            {note(c)}
            <div className="replies">{comments.filter((r) => r.parent === c.id).map(note)}</div>
          </div>
        ))}
      </div>
      <div className="compose">
        {reply && <button onClick={() => to(null)}>Reply to {reply.author} ×</button>}
        {(selection || block) && (
          <blockquote
            onClick={() => {
              select('')
              anchor('')
              suggesting(false)
            }}
          >
            {selection || 'Selected block'} ×
          </blockquote>
        )}
        <textarea
          ref={entry}
          value={body}
          rows={3}
          placeholder="Add a local comment…"
          onChange={(e) => set(e.target.value)}
          onKeyDown={(e) => {
            if (e.metaKey && e.key === 'Enter') void send()
          }}
        />
        {selection && (
          <label className="rule">
            <input type="checkbox" checked={suggest} onChange={(e) => suggesting(e.target.checked)} />
            Suggest an edit
          </label>
        )}
        {selection && suggest && (
          <textarea
            value={replacement}
            onChange={(e) => replace(e.target.value)}
            placeholder="Replacement text"
          />
        )}
        <div className="row-actions">
          <small>Saved on this Mac</small>
          <span className="spacer" />
          <Btn
            className="primary"
            disabled={!body.trim() || busy || (!!selection && suggest && !replacement.trim())}
            icon={Send}
            size={15}
            onClick={send}
          >
            Post
          </Btn>
        </div>
      </div>
    </>
  )
}
function VersionDifference({ from, to }: { from: Page; to: Page }) {
  const [limit, show] = useState(100)
  const diff = compareVersions(from, to)
  const options = [...diff.settings, ...(diff.rowOrderChanged ? ['row order'] : [])]
  return (
    <section className="version-diff">
      <p>
        <b>Compared with the current page</b>
      </p>
      {diff.sourceFormat && (
        <p className="muted">The original Notion text may include different formatting and property names.</p>
      )}
      {options.length > 0 && <p>Changed settings · {options.join(', ')}</p>}
      {diff.wholeSection && <p className="muted">Large change shown as a single replaced section.</p>}
      <p>
        {!diff.changes.length
          ? 'No text or property changes'
          : diff.added + ' lines added · ' + diff.removed + ' removed'}
      </p>
      {diff.changes.slice(0, limit).map((c, n) => (
        <div className={c.kind} key={n}>
          <span aria-label={c.kind + ' line ' + c.line}>
            {c.kind === 'added' ? '+' : '−'} {c.line}
          </span>
          <span>{c.text}</span>
        </div>
      ))}
      {diff.changes.length > limit && <Btn onClick={() => show(limit + 100)}>Show more changes</Btn>}
    </section>
  )
}
function HistoryPanel({ p }: { p: Page }) {
  const { flush, reload, toast, create, setPanel } = useApp()
  const [items, set] = useState<{ rev: number; title: string; time: string; actor: string }[]>([]),
    [compare, toggle] = useState(false),
    [preview, choose] = useState<Page | null>(null)
  useEffect(() => {
    let active = true
    void run('history', { id: p.id }).then((items) => {
      if (active) set(items)
    })
    return () => {
      active = false
    }
  }, [p.id, p.rev])
  useEffect(() => {
    choose(null)
    toggle(false)
  }, [p.id])
  const restore = async () => {
    await flush()
    await run('restoreVersion', { id: p.id, rev: preview?.rev, expected: p.rev })
    choose(null)
    await reload()
    toast('Earlier version restored')
  }
  return (
    <div className="panel-scroll">
      {preview && preview.id === p.id ? (
        <>
          <Btn
            icon={ChevronLeft}
            onClick={() => {
              choose(null)
              toggle(false)
            }}
          >
            All versions
          </Btn>
          <h3 className="version-title">{preview.title || 'Untitled'}</h3>
          <p className="muted">{new Date(preview.updated).toLocaleString('en-GB')}</p>
          {preview.rev <= 0 && (
            <p>Read-only Notion snapshot. Its text and properties can be copied into a separate note.</p>
          )}
          <div className="row-actions">
            {p.rev !== preview.rev && (
              <Btn className="border" onClick={() => toggle(!compare)}>
                {compare ? 'Show version' : 'Compare with current'}
              </Btn>
            )}
            <Btn
              icon={Copy}
              label="Copy version text"
              onClick={async () => {
                await run('copy', { text: '# ' + preview.title + '\n\n' + versionText(preview) })
                toast('Version text copied')
              }}
            />
          </div>
          {compare ? <VersionDifference from={preview} to={p} /> : <pre>{versionText(preview)}</pre>}
          {preview.rev <= 0 ? (
            <Btn
              icon={FilePlus2}
              className="primary"
              onClick={async () => {
                await create({
                  title: (preview.title || 'Untitled') + ' · Recovered',
                  markdown: versionText(preview),
                })
                setPanel(null)
                toast('Recovered a separate note. The original is unchanged.')
              }}
            >
              Save as a separate page
            </Btn>
          ) : (
            p.rev !== preview.rev && (
              <Btn icon={RotateCcw} className="primary" onClick={restore}>
                Restore this version
              </Btn>
            )
          )}
        </>
      ) : (
        items.map((v) => (
          <button
            className="revision"
            key={v.rev}
            onClick={async () => choose(await run('version', { id: p.id, rev: v.rev }))}
          >
            <Clock3 size={16} />
            <span>
              {new Date(v.time).toLocaleString('en-GB')}
              <small>
                {v.rev <= 0 ? 'Notion snapshot · Read only' : v.actor + ' · Revision ' + v.rev}
                {v.rev === p.rev ? ' · Current' : ''}
              </small>
            </span>
          </button>
        ))
      )}
    </div>
  )
}
import { isChat } from '../core/chats'
import { BookOpenCheck, Eye as EyePreview } from 'lucide-react'
import { Picking, SourcePicker, sourceURL, Evidence, openReference, type Picked } from './Sources'
import type { Reference } from '../core/documentKinds'
type Exchange = {
  question: string
  answer: string
  sources: Reference[]
  context?: string
  skill?: { id: string; title: string; rev: number }
  quote?: string
  block?: string
  page?: string
}
function Assistant() {
  const { doc, index, flush, create, toast, quote, quoteBlock, nav, refresh, reload, setPanel } = useApp()
  const { skill, pickSkill, byId } = useApp()
  const selectedSkill = skill ? byId.get(skill.id) : undefined
  const originalBlock = useRef(quoteBlock.current)
  const [draft, set] = useState(''),
    [conversation, add] = useState<Exchange[]>([]),
    [busy, working] = useState(false),
    [scope, scopeSet] = useState(doc ? 'page' : 'workspace'),
    [error, fail] = useState(''),
    [selection, select] = useState(quote.current)
  const body = useRef<HTMLDivElement>(null)
  const previous = useRef(doc?.id)
  const [kept, keep] = useState<{ id: string; rev: number; count: number } | null>(null)
  const [storing, store] = useState(false)
  const [picked, pick] = useState<Picked[]>([])
  const [picking, openPicker] = useState(false)
  const [evidence, inspect] = useState<{ sources: Reference[]; initial?: number; preview?: boolean } | null>(
    null,
  )
  const chosen = scope === 'sources'
  const withCurrent: Picked[] = doc ? [{ key: doc.id, title: doc.title || 'Untitled', file: false }] : []
  const clearSource = (p: Picked) => {
    if (picked.length === 1) scopeSet('none')
    pick(picked.filter((s) => s.key !== p.key))
  }
  const retain = async (separate = false) => {
    if (storing) return
    try {
      store(true)
      await flush()
      const target = separate
        ? undefined
        : (kept ?? (isChat(doc) && scope === 'page' && doc ? { id: doc.id, rev: doc.rev } : undefined))
      const turns = conversation
        .slice(separate ? 0 : kept?.count || 0)
        .map((x) => ({ question: x.question, answer: x.answer, sources: x.sources.map(sourceURL) }))
      const saved = await run<Page>('saveChat', { ...target, turns })
      keep({ id: saved.id, rev: saved.rev, count: conversation.length })
      fail('')
      await refresh()
      if (saved.id === doc?.id) await reload()
      toast('Conversation saved in Chat')
    } catch (err) {
      fail((err as Error).message)
    } finally {
      store(false)
    }
  }
  useEffect(() => {
    if (previous.current !== doc?.id) {
      select('')
      previous.current = doc?.id
    }
    if (!doc && scope === 'page') scopeSet('workspace')
  }, [doc?.id])
  const selected = scope === 'page' && doc ? selection : ''
  const context = chosen
    ? 'sources:' + picked.map((x) => x.key).join(',')
    : scope === 'page'
      ? doc?.id
      : scope
  const suggest = async (x: Exchange) => {
    if (!doc || doc.id !== x.page || !x.quote) return
    await flush()
    await run('comment', {
      page: doc.id,
      text: 'Suggested by Glimmer · ' + x.question,
      quote: x.quote,
      block: x.block || undefined,
      suggestion: x.answer,
    })
    await refresh()
    setPanel('comments')
  }
  const save = (x: Exchange) => {
    const sources = x.sources.map(
      (s, i) =>
        '[' + (i + 1) + '. ' + s.title.replace(/[\n\[\]]/g, ' ') + '](' + (s.url ?? pageUrl(s.id)) + ')',
    )
    return create({
      title: x.question.slice(0, 90),
      markdown: x.answer + (sources.length ? '\n\n## Sources\n\n' + sources.join('\n\n') : ''),
    })
  }
  const ask = async (question: string, preview = false) => {
    if ((!question.trim() && !skill && !preview) || busy) return
    const visibleQuestion = question.trim() || selectedSkill?.title || 'Writing skill'
    working(true)
    fail('')
    if (!preview) set('')
    try {
      await flush()
      const result = await run<Exchange>(preview ? 'previewAI' : 'ask', {
        skill,
        question: question + (selected ? '\nSelected passage\n' + selected : ''),
        ids: chosen
          ? picked.filter((s) => !s.file).map((s) => s.key)
          : scope === 'page' && doc
            ? [doc.id]
            : [],
        files: chosen ? picked.filter((s) => s.file).map((s) => s.key) : [],
        workspace: scope === 'workspace',
        conversation: conversation
          .filter((x) => x.context === context)
          .slice(-3)
          .map((x) => x.question + '\n' + x.answer)
          .join('\n\n'),
      })
      if (preview) {
        inspect({ sources: result.sources, preview: true })
        return
      }
      add((old) => [
        ...old,
        {
          ...result,
          question: visibleQuestion,
          context,
          quote: selected,
          block: originalBlock.current,
          page: doc?.id,
        },
      ])
      pickSkill(undefined)
      setTimeout(() => body.current?.scrollTo(0, body.current.scrollHeight), 20)
    } catch (e) {
      fail((e as Error).message)
      if (!preview) set(question)
    } finally {
      working(false)
    }
  }
  return (
    <>
      <div className="panel-scroll" ref={body}>
        {!conversation.length && (
          <div className="ai-intro">
            <div>
              <Sparkles size={23} />
            </div>
            <h2>{isChat(doc) && scope === 'page' ? 'Continue this chat' : 'How can I help?'}</h2>
            <p>Glimmer reads your chosen context on this Mac. It can draft text and answer questions.</p>
            {index.ai ? (
              (selected
                ? [
                    'Make the selection more concise',
                    'Correct spelling and grammar',
                    'Rewrite in plain English',
                  ]
                : ['Summarise the key points', 'List the open actions and blockers', 'Draft a short handover']
              ).map((q) => (
                <button
                  disabled={busy}
                  key={q}
                  onClick={() =>
                    ask(
                      q +
                        (selected
                          ? '. Return only the revised passage, without commentary or citations.'
                          : ''),
                    )
                  }
                >
                  {q}
                  <ArrowUpRight size={14} />
                </button>
              ))
            ) : (
              <p>Glimmer chat is unavailable.</p>
            )}
          </div>
        )}
        {conversation.map((x, i) => (
          <div key={i} className="exchange">
            <div className="question">{x.question}</div>
            {x.skill && (
              <button className="source truncate" onClick={() => nav(x.skill!.id)}>
                Skill · {x.skill.title}
              </button>
            )}
            <p>{x.answer}</p>
            {x.sources.map((s, j) => (
              <div key={sourceURL(s)}>
                <div className="evidence-source">
                  <button className="source truncate" title={s.title} onClick={() => openReference(s, nav)}>
                    [{j + 1}] {s.title}
                  </button>
                  {s.excerpt && (
                    <Btn
                      label={'Inspect source ' + (j + 1)}
                      icon={BookOpenCheck}
                      size={14}
                      onClick={() => inspect({ sources: x.sources, initial: j })}
                    />
                  )}
                </div>
                {s.notice && <small className="file-notice">{s.notice}</small>}
              </div>
            ))}
            <div className="row-actions">
              <Btn
                icon={Copy}
                label="Copy answer"
                onClick={async () => {
                  await run('copy', { text: x.answer })
                  toast('Copied')
                }}
              />
              {doc && !doc.db && !doc.locked && (
                <Btn
                  icon={ArrowDown}
                  size={14}
                  onClick={async () => {
                    const blocks = await run('parse', { markdown: x.answer })
                    window.dispatchEvent(new CustomEvent('append-blocks', { detail: blocks }))
                    toast('Inserted into the page')
                  }}
                >
                  Insert
                </Btn>
              )}
              <Btn icon={FilePlus2} size={14} onClick={() => save(x)}>
                Save page
              </Btn>
              {doc && x.quote && doc.id === x.page && !doc.locked && (
                <Btn icon={MessageSquare} size={14} onClick={() => suggest(x)}>
                  Suggest edit
                </Btn>
              )}
            </div>
          </div>
        ))}
        {busy && (
          <div className="ai-working">
            <LoaderCircle size={15} className="spin" />
            Working locally…
          </div>
        )}
        {error && <p className="danger">{error}</p>}
      </div>
      {evidence && <Evidence {...evidence} close={() => inspect(null)} />}
      <div className="compose ai-compose">
        {picking && (
          <SourcePicker
            items={picked.length ? picked : scope === 'page' ? withCurrent : []}
            save={(items) => {
              pick(items)
              scopeSet('sources')
              openPicker(false)
            }}
            close={() => openPicker(false)}
          />
        )}
        {chosen && <Picking items={picked} remove={clearSource} disabled={busy} />}
        {selected && <blockquote onClick={() => select('')}>{selected} ×</blockquote>}
        {!!conversation.length && !busy && (
          <div className="row-actions chat-actions">
            <Btn
              className="subtle"
              size={14}
              disabled={storing}
              onClick={() => {
                add([])
                fail('')
                select('')
                set('')
                keep(null)
                pick([])
                if (isChat(doc) || chosen) scopeSet('none')
              }}
            >
              New chat
            </Btn>
            <span className="spacer" />
            {kept && (
              <Btn disabled={storing} onClick={() => nav(kept.id)}>
                Open chat
              </Btn>
            )}
            {(error || isChat(doc)) && kept?.count !== conversation.length && (
              <Btn disabled={storing} onClick={() => retain(true)}>
                Save copy
              </Btn>
            )}
            {kept?.count !== conversation.length && (
              <Btn className="border" disabled={storing} onClick={() => retain()}>
                {kept || (isChat(doc) && scope === 'page') ? 'Add to chat' : 'Save chat'}
              </Btn>
            )}
          </div>
        )}
        <SkillChoice busy={busy} />
        <textarea
          aria-label="Ask Glimmer"
          placeholder={skill ? 'Add any extra instructions…' : 'Ask Glimmer…'}
          rows={3}
          value={draft}
          onChange={(e) => set(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              void ask(draft)
            }
          }}
        />
        <div className="row-actions">
          <Btn label="Choose sources" icon={Paperclip} onClick={() => openPicker(true)} disabled={busy} />
          <select
            value={scope}
            aria-label="AI context"
            disabled={busy}
            onChange={(e) =>
              e.target.value === 'sources' && !picked.length ? openPicker(true) : scopeSet(e.target.value)
            }
          >
            {doc && <option value="page">This page</option>}
            <option value="sources">
              {picked.length ? 'Selected (' + picked.length + ')' : 'Choose sources…'}
            </option>
            <option value="workspace">Search workspace</option>
            <option value="none">Chat only</option>
          </select>
          {scope !== 'none' && (
            <Btn
              label="Preview sources"
              icon={EyePreview}
              size={16}
              disabled={busy}
              onClick={() => ask(draft, true)}
            />
          )}
          <span className="spacer" />
          {busy ? (
            <Btn icon={Square} label="Stop" onClick={() => run('cancelAI')} />
          ) : (
            <Btn
              label="Send"
              className="primary"
              icon={ArrowUp}
              disabled={
                (!draft.trim() && !skill) ||
                !index.ai ||
                !!(skill && (selectedSkill?.rev !== skill.rev || selectedSkill?.trashed))
              }
              onClick={() => ask(draft)}
            />
          )}
        </div>
      </div>
      <small className="ai-note">Local AI can make mistakes. Check important details.</small>
    </>
  )
}
export function SidePanel() {
  const { doc, panel, setPanel } = useApp()
  const I =
    panel === 'properties'
      ? PropertiesPanel
      : panel === 'comments'
        ? MessageSquare
        : panel === 'history'
          ? History
          : panel === 'ai'
            ? Sparkles
            : TableOfContents
  return (
    <div className="side-panel">
      <div className="panel-head">
        <I size={17} />
        {panel === 'properties'
          ? 'Details'
          : panel === 'comments'
            ? 'Comments'
            : panel === 'history'
              ? 'Version history'
              : panel === 'ai'
                ? 'Ask Glimmer'
                : 'Outline'}
        <span className="spacer" />
        <Btn icon={X} label="Close panel" onClick={() => setPanel(null)} />
      </div>
      {panel === 'ai' ? (
        <Assistant />
      ) : doc ? (
        panel === 'properties' ? (
          <div className="panel-scroll">
            <PageProperties key={doc.id} p={doc} inPanel />
          </div>
        ) : panel === 'history' ? (
          <HistoryPanel p={doc} />
        ) : panel === 'comments' ? (
          <Comments key={doc.id} p={doc} />
        ) : (
          <Outline />
        )
      ) : null}
    </div>
  )
}
