import React, { useState, type ReactNode } from 'react'
import {
  AlarmClock,
  BadgeCheck,
  ArrowRight,
  BookOpen,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  Clipboard,
  Copy,
  Ellipsis,
  FilePlus2,
  FolderOpen,
  FolderPlus,
  History,
  Home,
  Inbox,
  LayoutTemplate,
  Link,
  Lock,
  AppWindow,
  Maximize,
  Mic,
  Plus,
  Search,
  Settings,
  Sparkles,
  SquarePen,
  Star,
  StarOff,
  TableOfContents,
  Trash2,
  Type,
  Unlock,
  Upload,
  Download,
  Keyboard,
  SquareArrowOutUpRight,
} from 'lucide-react'
import { Btn, IconOf, Pop, Row, ago, useApp, type Icon } from './common'
import { reviewDue } from '../core/wiki'
import { dateOfMeeting } from './Meetings'
import { isChat } from '../core/chats'
import { SectionTabs, areaNames, actionNames } from './NavTabs'
import { sidebarState, type PanelTab } from '../core/sidebar'
import { cleanId, linkedUrl, today, type Page, type Summary } from '../core/types'

export function PageMenu({
  p,
  close,
  full = true,
}: {
  p: Summary | Page
  close: () => void
  full?: boolean
}) {
  const { act, nav, create, update } = useApp()
  const action = (name: string) => {
    close()
    void act(name, p.id)
  }
  return (
    <>
      {full && (
        <>
          <div className="fonts">
            {(['default', 'serif', 'mono'] as const).map((f) => (
              <button
                key={f}
                className={p.font === f ? 'chosen' : ''}
                disabled={p.locked}
                onClick={() => update(p.id, { font: f })}
              >
                <b className={f}>Ag</b>
                {f === 'default' ? 'Default' : f === 'serif' ? 'Serif' : 'Mono'}
              </button>
            ))}
          </div>
          <Row
            icon={Maximize}
            disabled={p.locked}
            active={p.wide}
            onClick={() => update(p.id, { wide: !p.wide })}
          >
            Full width
          </Row>
          <Row
            icon={Type}
            disabled={p.locked}
            active={p.small}
            onClick={() => update(p.id, { small: !p.small })}
          >
            Small text
          </Row>
          <hr />
        </>
      )}
      {!full && (
        <Row
          icon={SquareArrowOutUpRight}
          onClick={() => {
            close()
            void nav(p.id, true)
          }}
        >
          Open in new tab
        </Row>
      )}
      <Row
        icon={AppWindow}
        onClick={() => {
          close()
          const view =
            p.db && full
              ? sessionStorage.getItem('view.' + p.id) || localStorage.getItem('view.' + p.id)
              : undefined
          void nav(view ? linkedUrl(p.id, view) : p.id, 'window')
        }}
      >
        Open in new window
      </Row>
      {!p.db && !p.locked && !p.template && (
        <Row icon={FolderPlus} onClick={() => action('newFolder')}>
          New file folder
        </Row>
      )}
      <Row icon={p.favourite ? StarOff : Star} onClick={() => action('favourite')}>
        {p.favourite ? 'Remove from favourites' : 'Add to favourites'}
      </Row>
      <Row icon={Link} onClick={() => action('link')}>
        Copy link
      </Row>
      {full && p.source?.startsWith('https://app.notion.com/p/') && (
        <Row
          icon={SquareArrowOutUpRight}
          onClick={() => {
            close()
            void act('external', p.source)
          }}
        >
          Open original in Notion
        </Row>
      )}
      {full && (
        <Row icon={Clipboard} onClick={() => action('markdown')}>
          Copy as Markdown
        </Row>
      )}
      <Row icon={Copy} onClick={() => action('duplicate')}>
        Duplicate
      </Row>
      {p.kind !== 'row' && (
        <Row icon={ArrowRight} disabled={p.locked} onClick={() => action('move')}>
          Move to…
        </Row>
      )}
      {p.kind !== 'database' && !p.locked && (
        <Row
          icon={FilePlus2}
          onClick={() => {
            close()
            void create({ parent: p.id })
          }}
        >
          Add subpage
        </Row>
      )}
      {full && (
        <>
          <Row
            icon={LayoutTemplate}
            active={!!p.template}
            disabled={p.locked}
            onClick={() => {
              close()
              void update(p.id, { template: !p.template })
            }}
          >
            Use as template
          </Row>
          <Row icon={AlarmClock} disabled={p.locked} onClick={() => action('reminder')}>
            {p.reminder ? 'Change reminder' : 'Remind me'}
          </Row>
          {p.kind === 'page' && (
            <Row icon={Sparkles} onClick={() => action('skillSettings')}>
              {p.skill ? 'AI skill settings' : 'Use as AI skill'}
            </Row>
          )}
          <Row icon={BadgeCheck} onClick={() => action('review')}>
            {p.kind === 'page' ? 'Wiki and verification' : 'Page verification'}
          </Row>
          <Row icon={TableOfContents} onClick={() => action('outline')}>
            Page outline
          </Row>
          <Row icon={History} onClick={() => action('history')}>
            Version history
          </Row>
          <Row icon={Download} onClick={() => action('export')}>
            Export…
          </Row>
        </>
      )}
      <Row icon={p.locked ? Unlock : Lock} onClick={() => action('lock')}>
        {p.locked ? 'Unlock page' : 'Lock page'}
      </Row>
      <hr />
      <Row className="danger" icon={Trash2} disabled={p.locked} onClick={() => action('trash')}>
        Move to bin
      </Row>
      <div className="menu-footer">
        Edited {ago(p.updated).toLowerCase()} by {p.updatedBy}
      </div>
    </>
  )
}
function Tree({
  p,
  level = 0,
  flat = false,
  map,
}: {
  p: Summary
  level?: number
  flat?: boolean
  map: Map<string, Summary[]>
}) {
  const { where, nav, prefs, index, create, update, byId } = useApp()
  const children = map.get(p.id) || [],
    open = index.prefs.expanded.includes(p.id)
  const [drop, setDrop] = useState('')
  const expand = () =>
    prefs({
      expanded: open ? index.prefs.expanded.filter((x) => x !== p.id) : [...index.prefs.expanded, p.id],
    })
  return (
    <>
      <div
        className={'tree ' + (where === p.id ? 'active ' : '') + drop}
        style={{ paddingLeft: 8 + Math.min(6, level) * 16 }}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData('application/folio-page', p.id)
          e.dataTransfer.effectAllowed = 'move'
        }}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes('application/folio-page')) return
          e.preventDefault()
          const rect = e.currentTarget.getBoundingClientRect(),
            fraction = (e.clientY - rect.top) / rect.height
          setDrop(fraction < 0.27 ? 'before' : fraction > 0.73 || p.db ? 'after' : 'inside')
        }}
        onDragLeave={() => setDrop('')}
        onDrop={(e) => {
          e.preventDefault()
          const id = e.dataTransfer.getData('application/folio-page'),
            source = byId.get(id)
          setDrop('')
          if (!source || source.id === p.id || !drop) return
          if (drop === 'inside') {
            void update(id, { parent: p.id })
            if (!open) void expand()
          } else {
            const siblings = map.get(p.parent || 'root') || [],
              i = siblings.findIndex((x) => x.id === p.id)
            const next =
              siblings[i + (drop === 'before' ? -1 : 1)]?.order ??
              p.order + (drop === 'before' ? -2048 : 2048)
            void update(id, { parent: p.parent, order: (p.order + next) / 2 })
          }
        }}
      >
        <button
          className="tree-icon"
          aria-label={
            children.length && !flat
              ? open
                ? 'Collapse ' + p.title
                : 'Expand ' + p.title
              : p.title + ' icon'
          }
          onClick={() => (children.length && !flat ? expand() : nav(p.id))}
        >
          <IconOf p={p} size={16} />
          {children.length > 0 && !flat && (
            <span className="caret">{open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</span>
          )}
        </button>
        <button
          title={p.title || 'Untitled'}
          className="truncate tree-label"
          onClick={(e) => nav(p.id, e.altKey && e.shiftKey ? 'window' : e.metaKey)}
        >
          {p.title || 'Untitled'}
        </button>
        <div className="tree-actions">
          <Pop
            label={'Options for ' + p.title}
            trigger={<Ellipsis size={15} />}
            className="tiny square"
            align="left"
          >
            {(close) => <PageMenu p={p} close={close} full={false} />}
          </Pop>
          {!p.locked && (
            <Btn
              label={p.db ? 'New row' : 'New subpage'}
              className="tiny"
              size={15}
              icon={Plus}
              onClick={() => create({ parent: p.id })}
            />
          )}
        </div>
      </div>
      {!flat && open && children.map((c) => <Tree key={c.id} p={c} level={level + 1} map={map} />)}
    </>
  )
}
function Group({ name, add, children }: { name: string; add?: () => void; children: ReactNode }) {
  const [show, set] = useState(true)
  return (
    <section className="side-group">
      <div className="side-label">
        <button onClick={() => set(!show)}>
          {name}
          <ChevronRight size={12} style={{ transform: show ? 'rotate(90deg)' : '' }} />
        </button>
        {add && <Btn label={'New page in ' + name} size={14} icon={Plus} onClick={add} />}
      </div>
      {show && children}
    </section>
  )
}
import { useReminders } from './DateMentions'
export function Sidebar() {
  const { index, where, prefs, nav, pages, create, act, overlay, panel, update, byId } = useApp()
  const tabs = sidebarState(index.prefs).tabs
  const [selected, choose] = useState('')
  const active = tabs.find((t) => t.id === selected) || tabs[0]
  const due = useReminders(pages)
  const cfg = index.prefs,
    unread =
      index.comments.filter((c) => !c.resolved && c.time > cfg.readAt && c.author !== cfg.user).length +
      pages.filter(reviewDue).length +
      due.length
  const map = new Map<string, Summary[]>()
  for (const p of pages) {
    if (p.kind === 'row' || p.template) continue
    const key = p.parent || 'root'
    if (!map.has(key)) map.set(key, [])
    map.get(key)!.push(p)
  }
  const favourites = pages.filter((p) => p.favourite)
  const roots = map.get('root') || []
  const team = (p: Summary) => p.source?.startsWith('notion:team:')
  const collections: Record<PanelTab['sections'][number], Summary[]> = {
    favourites,
    teamspaces: roots.filter(team),
    private: roots.filter((p) => !team(p) && !isChat(p)),
    recents: [...new Set(cfg.recent.map(cleanId))]
      .flatMap((id) => {
        const p = byId.get(id)
        return p && !p.template && !p.trashed ? [p] : []
      })
      .slice(0, 10),
    databases: pages.filter((p) => !!p.db && !p.template),
    chats: pages.filter(isChat).sort((a, b) => b.updated.localeCompare(a.updated)),
    today: pages
      .filter(
        (p) =>
          (p.kind === 'meeting' || p.kind === 'event' || p.meeting) &&
          !p.template &&
          dateOfMeeting(p, byId).slice(0, 10) === today(),
      )
      .sort((a, b) => dateOfMeeting(a, byId).localeCompare(dateOfMeeting(b, byId))),
    notes: pages
      .filter((p) => (p.kind === 'meeting' || p.meeting) && !p.template)
      .sort((a, b) => b.updated.localeCompare(a.updated))
      .slice(0, 30),
    links: [],
  }
  const buttonIcons: Record<PanelTab['shortcuts'][number], Icon> = {
    search: Search,
    home: Home,
    inbox: Inbox,
    tasks: CircleCheck,
    calendar: CalendarDays,
    meetings: Mic,
    files: FolderOpen,
    ai: Sparkles,
    new: Plus,
    database: LayoutTemplate,
    newEvent: Plus,
    newMeeting: Plus,
    all: BookOpen,
    guide: BookOpen,
    settings: Settings,
    templates: LayoutTemplate,
  }
  const item = (icon: Icon, name: string, key: string, action?: () => void, hint?: ReactNode) => (
    <button
      key={key}
      className={'nav-item ' + (where === key || (key === 'ai' && panel === 'ai') ? 'active' : '')}
      onClick={action ?? (() => nav(key))}
    >
      {React.createElement(icon, { size: 17, strokeWidth: 1.75 })}
      <span>{name}</span>
      {hint}
    </button>
  )
  return (
    <aside>
      <div className="traffic">
        <Btn label="New page" icon={SquarePen} onClick={() => create()} />
      </div>
      <Pop
        label="Workspace menu"
        plain
        className="workspace"
        width={242}
        align="left"
        trigger={
          <>
            <img src="assets/logo.svg" />
            <span className="truncate">{cfg.name}</span>
            <ChevronDown size={14} />
          </>
        }
      >
        {(close) => (
          <>
            <div className="menu-caption">Folio · on this Mac</div>
            <Row
              icon={Settings}
              onClick={() => {
                close()
                void act('settings')
              }}
            >
              Workspace settings
            </Row>
            <Row
              icon={FolderOpen}
              onClick={() => {
                close()
                void nav('all')
              }}
            >
              All pages
            </Row>
            <Row
              icon={Clipboard}
              onClick={() => {
                close()
                void act('clipboardClip')
              }}
            >
              Clip from clipboard
            </Row>
            <Row
              icon={Upload}
              onClick={() => {
                close()
                void act('import')
              }}
            >
              Import
            </Row>
            <Row
              icon={Download}
              onClick={() => {
                close()
                overlay({ type: 'export' })
              }}
            >
              Back up workspace
            </Row>
            <hr />
            <Row
              icon={Keyboard}
              onClick={() => {
                close()
                void act('shortcuts')
              }}
            >
              Keyboard shortcuts
            </Row>
            <Row
              icon={BookOpen}
              onClick={() => {
                close()
                void act('guide')
              }}
            >
              Folio guide
            </Row>
          </>
        )}
      </Pop>
      <SectionTabs active={active.id} select={choose} />
      <nav className="sidebar-shortcuts">
        {active.shortcuts.map((k) =>
          item(
            buttonIcons[k],
            actionNames[k],
            k,
            ['search', 'ai', 'new', 'newMeeting', 'newEvent', 'database', 'settings', 'templates'].includes(k)
              ? () => act(k)
              : undefined,
            k === 'search' ? (
              <kbd>⌘ K</kbd>
            ) : k === 'ai' ? (
              <kbd>⌘ J</kbd>
            ) : k === 'inbox' && unread ? (
              <span className="count">{unread}</span>
            ) : null,
          ),
        )}
      </nav>
      <div
        className="side-scroll"
        onDragOver={(e) => {
          if (e.target === e.currentTarget && e.dataTransfer.types.includes('application/folio-page'))
            e.preventDefault()
        }}
        onDrop={(e) => {
          if (e.target === e.currentTarget) {
            const id = e.dataTransfer.getData('application/folio-page')
            if (id) void update(id, { parent: null })
          }
        }}
      >
        {active.sections.map((k) => {
          const entries = collections[k]
          if (k === 'links')
            return (
              <Group name="Pinned links" key={k}>
                {active.links?.map(({ page, view }) => {
                  const p = byId.get(page)
                  if (!p || p.trashed) return null
                  const title =
                    (p.title || 'Untitled') +
                    (view ? ' · ' + (p.db?.views.find((v) => v.id === view)?.name || 'Missing view') : '')
                  return (
                    <button
                      key={page + (view ?? '')}
                      className="nav-item pinned-link"
                      title={title}
                      aria-label={title}
                      onClick={(e) =>
                        nav(linkedUrl(page, view), e.altKey && e.shiftKey ? 'window' : e.metaKey)
                      }
                    >
                      <IconOf p={p} size={16} />
                      <span className="truncate">{title}</span>
                    </button>
                  )
                })}
                {!active.links?.length && (
                  <p className="empty-section">Pin pages or views in Customise sidebar.</p>
                )}
              </Group>
            )
          if (!entries.length && !['private', 'chats', 'notes', 'today'].includes(k)) return null
          return (
            <Group
              key={k}
              name={areaNames[k]}
              add={k === 'private' ? () => create() : k === 'notes' ? () => act('newMeeting') : undefined}
            >
              {entries.map((p) =>
                ['private', 'teamspaces', 'favourites'].includes(k) ? (
                  <Tree key={p.id} p={p} flat={k === 'favourites'} map={map} />
                ) : (
                  <button
                    key={p.id}
                    className="nav-item quick-link"
                    aria-label={p.title || 'Untitled'}
                    onClick={(e) => nav(p.id, e.altKey && e.shiftKey ? 'window' : e.metaKey)}
                    title={p.title || 'Untitled'}
                  >
                    <IconOf p={p} size={16} />
                    <span className="truncate">{p.title || 'Untitled'}</span>
                  </button>
                ),
              )}
              {k === 'private' ? (
                <button className="nav-item sub" onClick={() => create()}>
                  <Plus size={16} />
                  Add a page
                </button>
              ) : !entries.length ? (
                <p className="empty-section">
                  {k === 'today'
                    ? 'No meetings or events today.'
                    : k === 'chats'
                      ? 'Chats you save in Ask Glimmer will appear here.'
                      : 'No meeting notes yet.'}
                </p>
              ) : null}
            </Group>
          )
        })}
      </div>
      <div className="side-bottom">
        {item(LayoutTemplate, 'Templates', 'templates', () => act('templates'))}
        {item(Upload, 'Import', 'import', () => act('import'))}
        {item(Trash2, 'Bin', 'trash')}
        {item(Settings, 'Settings', 'settings', () => act('settings'))}
      </div>
      <div
        className="resize"
        onMouseDown={(e) => {
          e.preventDefault()
          const el = document.querySelector<HTMLElement>('.app')!
          const move = (e: MouseEvent) =>
            el.style.setProperty('--side', Math.max(190, Math.min(430, e.clientX)) + 'px')
          const up = (e: MouseEvent) => {
            window.removeEventListener('mousemove', move)
            window.removeEventListener('mouseup', up)
            void prefs({ sidebar: Math.max(190, Math.min(430, e.clientX)) })
          }
          window.addEventListener('mousemove', move)
          window.addEventListener('mouseup', up)
        }}
      />
    </aside>
  )
}
