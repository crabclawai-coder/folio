import { useState } from 'react'
import {
  ArrowUp,
  ArrowDown,
  BookOpen,
  FolderOpen,
  Home,
  MessageCircle,
  Mic,
  Star,
  CalendarDays,
  CircleCheck,
  Ellipsis,
  Plus,
  X,
} from 'lucide-react'
import { sidebarState, initialTabs, sections, shortcuts, symbols, type PanelTab } from '../core/sidebar'
import { uid, titleCase } from '../core/types'
import { Btn, Modal, FieldLabel, run, useApp, type Icon } from './common'

export const areaNames: Record<(typeof sections)[number], string> = {
  favourites: 'Favourites',
  teamspaces: 'Teamspaces',
  private: 'Private',
  recents: 'Recently visited',
  chats: 'Saved chats',
  today: 'Today',
  notes: 'My meetings',
  databases: 'Databases',
  links: 'Pinned links',
}
export const actionNames: Record<(typeof shortcuts)[number], string> = {
  home: 'Home',
  ai: 'Ask Glimmer',
  search: 'Search',
  files: 'Files',
  meetings: 'Meetings',
  inbox: 'Inbox',
  tasks: 'My tasks',
  calendar: 'Calendar',
  new: 'New page',
  database: 'New database',
  newMeeting: 'New meeting note',
  newEvent: 'New event',
  all: 'All pages',
  guide: 'Folio guide',
  settings: 'Settings',
  templates: 'Templates',
}
const icons: Record<(typeof symbols)[number], Icon> = {
  home: Home,
  chat: MessageCircle,
  meetings: Mic,
  star: Star,
  calendar: CalendarDays,
  tasks: CircleCheck,
  book: BookOpen,
  folder: FolderOpen,
}
function move<T>(array: T[], index: number, diff: number) {
  const result = array.slice()
  const [item] = result.splice(index, 1)
  result.splice(index + diff, 0, item)
  return result
}
export function SectionTabs({ active, select }: { active: string; select: (id: string) => void }) {
  const { index } = useApp(),
    { tabs } = sidebarState(index.prefs)
  const [editing, toggle] = useState(false)
  return (
    <div className="section-tabs">
      <div
        className={'tab-strip' + (tabs.length > 3 ? ' compact' : '')}
        role="tablist"
        aria-label="Sidebar tabs"
      >
        {tabs.map((t) => {
          const I = icons[t.icon] || FolderOpen
          return (
            <button
              key={t.id}
              role="tab"
              aria-selected={active === t.id}
              className={active === t.id ? 'current' : ''}
              aria-label={t.name + ' sidebar'}
              title={t.name}
              onClick={() => select(t.id)}
            >
              <I size={14} />
              <span className="truncate">{t.name}</span>
            </button>
          )
        })}
      </div>
      <Btn label="Customise sidebar" size={15} icon={Ellipsis} onClick={() => toggle(true)} />
      {editing && <EditTabs current={active} select={select} close={() => toggle(false)} />}
    </div>
  )
}
function Reorder({
  name,
  i,
  count,
  move,
  remove,
}: {
  name: string
  i: number
  count: number
  move: (d: number) => void
  remove?: () => void
}) {
  return (
    <div className="row-actions">
      <Btn label={'Move ' + name + ' up'} size={14} icon={ArrowUp} disabled={!i} onClick={() => move(-1)} />
      <Btn
        label={'Move ' + name + ' down'}
        size={14}
        icon={ArrowDown}
        disabled={i + 1 === count}
        onClick={() => move(1)}
      />
      {remove && <Btn label={'Remove ' + name} size={15} icon={X} onClick={remove} />}
    </div>
  )
}
function Choices<T extends string>({
  items,
  names,
  order,
  update,
}: {
  items: readonly T[]
  names: Record<T, string>
  order: T[]
  update: (next: T[]) => void
}) {
  return (
    <>
      {order.map((key, i) => (
        <div key={key} className="tab-choice">
          <span className="grow">{names[key]}</span>
          <Reorder
            name={names[key]}
            i={i}
            count={order.length}
            move={(d) => update(move(order, i, d))}
            remove={() => update(order.filter((k) => k !== key))}
          />
        </div>
      ))}
      <div className="choice-grid">
        {items
          .filter((k) => !order.includes(k))
          .map((k) => (
            <Btn key={k} size={13} icon={Plus} onClick={() => update([...order, k])}>
              {names[k]}
            </Btn>
          ))}
      </div>
    </>
  )
}

function EditTabs({
  current,
  select,
  close,
}: {
  current: string
  select: (id: string) => void
  close: () => void
}) {
  const { index, byId, doc, refresh, toast } = useApp()
  const [original] = useState(() => sidebarState(index.prefs))
  const [tabs, change] = useState(original.tabs)
  const [id, choose] = useState(current)
  const [error, fail] = useState('')
  const [pin, setPin] = useState(doc?.id || ''),
    [view, setView] = useState('')
  const [query, filter] = useState('')
  const tab = tabs.find((t) => t.id === id) || tabs[0],
    pos = tabs.indexOf(tab)
  const links = tab.links || []
  const update = (next: Partial<PanelTab>) => change(tabs.map((t) => (t === tab ? { ...t, ...next } : t)))
  const save = async () => {
    try {
      await run('sidebarTabs', { revision: original.revision, tabs })
      await refresh()
      select(tab.id)
      close()
      toast('Sidebar saved')
    } catch (e) {
      fail((e as Error).message)
    }
  }
  const matches = index.pages.filter(
    (p) => !p.trashed && !p.template && (!query || p.title.toLowerCase().includes(query.toLowerCase())),
  )
  const add = () => {
    const tab: PanelTab = {
      id: uid(),
      icon: 'folder',
      name: 'New tab',
      shortcuts: ['search', 'new'],
      sections: ['links', 'recents'],
    }
    change([...tabs, tab])
    choose(tab.id)
  }
  return (
    <Modal
      title="Customise sidebar"
      width={650}
      close={close}
      footer={
        <>
          <Btn
            onClick={() => {
              change(initialTabs())
              choose('home')
            }}
          >
            Reset layout
          </Btn>
          <span className="spacer" />
          <Btn onClick={close}>Cancel</Btn>
          <Btn onClick={save} className="primary">
            Save sidebar
          </Btn>
        </>
      }
    >
      <div className="tab-picker">
        {tabs.map((t) => (
          <Btn key={t.id} className={t === tab ? 'active' : ''} onClick={() => choose(t.id)}>
            {t.name || 'Untitled'}
          </Btn>
        ))}
        <Btn icon={Plus} label="Add sidebar tab" disabled={tabs.length >= 12} onClick={add} />
      </div>
      <div className="tab-setting">
        <FieldLabel label="Tab name">
          <input value={tab.name} maxLength={40} onChange={(e) => update({ name: e.target.value })} />
        </FieldLabel>
        <FieldLabel label="Icon">
          <select value={tab.icon} onChange={(e) => update({ icon: e.target.value as PanelTab['icon'] })}>
            {symbols.map((s) => (
              <option value={s} key={s}>
                {titleCase(s)}
              </option>
            ))}
          </select>
        </FieldLabel>
        <Reorder
          name="sidebar tab"
          i={pos}
          count={tabs.length}
          move={(dir) => change(move(tabs, pos, dir))}
          remove={
            tabs.length > 1
              ? () => {
                  const list = tabs.filter((t) => t !== tab)
                  change(list)
                  choose(list[0].id)
                }
              : undefined
          }
        />
      </div>
      <details open={tab.sections.includes('links')} className="tab-choices">
        <summary>Pinned links · {links.length}</summary>
        {links.map(({ page, view }, i) => {
          const target = byId.get(page)
          const label =
            (!target || target.trashed ? 'Unavailable' : target.title || 'Untitled') +
            (view ? ' · ' + (target?.db?.views.find((v) => v.id === view)?.name || 'Missing view') : '')
          return (
            <div className="tab-choice" key={page + (view || '')}>
              <span className="grow truncate">{label}</span>
              <Reorder
                name={label}
                count={links.length}
                i={i}
                move={(d) => update({ links: move(links, i, d) })}
                remove={() => update({ links: links.filter((_, j) => i !== j) })}
              />
            </div>
          )
        })}
        <div className="pin-filter">
          <input
            type="search"
            aria-label="Filter pages to pin"
            placeholder="Find a page or database"
            value={query}
            onChange={(e) => {
              filter(e.target.value)
              setPin('')
              setView('')
            }}
          />
          <select
            value={pin}
            aria-label="Page to pin"
            onChange={(e) => {
              setPin(e.target.value)
              setView('')
            }}
          >
            <option value="">Choose…</option>
            {matches
              .filter((p, i) => i < 150 || p.id === pin)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title || 'Untitled'}
                  {p.parent ? ' · ' + (byId.get(p.parent)?.title || '') : ''}
                </option>
              ))}
          </select>
          {byId.get(pin)?.db && (
            <select aria-label="View to pin" value={view} onChange={(e) => setView(e.target.value)}>
              <option value="">Default view</option>
              {byId.get(pin)?.db?.views.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          )}
          <Btn
            className="border"
            icon={Plus}
            disabled={!pin || links.some((l) => l.page === pin && (l.view || '') === view)}
            onClick={() =>
              update({
                links: [...links, { page: pin, ...(view ? { view } : {}) }],
                sections: tab.sections.includes('links') ? tab.sections : ['links', ...tab.sections],
              })
            }
          >
            Pin
          </Btn>
        </div>
      </details>
      <details className="tab-choices">
        <summary>Shortcuts · {tab.shortcuts.length}</summary>
        <Choices
          items={shortcuts}
          names={actionNames}
          order={tab.shortcuts}
          update={(shortcuts) => update({ shortcuts })}
        />
      </details>
      <details className="tab-choices">
        <summary>Sections · {tab.sections.length}</summary>
        <Choices
          items={sections}
          names={areaNames}
          order={tab.sections}
          update={(sections) => update({ sections })}
        />
      </details>
      <p className="muted">Changing tabs leaves all pages and database views in place.</p>
      {error && (
        <p role="alert" className="danger">
          {error}
        </p>
      )}
    </Modal>
  )
}
