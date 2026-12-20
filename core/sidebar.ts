import type { Preferences, Summary } from './types'
export const shortcuts = [
  'search',
  'home',
  'inbox',
  'tasks',
  'calendar',
  'meetings',
  'files',
  'ai',
  'new',
  'database',
  'newMeeting',
  'newEvent',
  'all',
  'templates',
  'settings',
  'guide',
] as const
export const sections = [
  'favourites',
  'private',
  'teamspaces',
  'recents',
  'chats',
  'today',
  'notes',
  'databases',
  'links',
] as const
export const symbols = ['home', 'chat', 'meetings', 'folder', 'star', 'calendar', 'tasks', 'book'] as const
export type PanelTab = {
  id: string
  name: string
  icon: (typeof symbols)[number]
  shortcuts: (typeof shortcuts)[number][]
  sections: (typeof sections)[number][]
  links?: { page: string; view?: string }[]
}
export function initialTabs(): PanelTab[] {
  return [
    {
      id: 'home',
      name: 'Home',
      icon: 'home',
      shortcuts: ['search', 'home', 'inbox', 'tasks', 'calendar', 'meetings', 'files', 'ai'],
      sections: ['favourites', 'private', 'teamspaces', 'recents'],
    },
    {
      id: 'chat',
      name: 'Chat',
      icon: 'chat',
      shortcuts: ['search', 'ai'],
      sections: ['chats', 'favourites', 'recents'],
    },
    {
      id: 'meetings',
      name: 'Meetings',
      icon: 'meetings',
      shortcuts: ['search', 'newMeeting', 'meetings', 'calendar', 'newEvent'],
      sections: ['today', 'notes'],
    },
  ]
}
export function sidebarState(prefs: Preferences) {
  return { revision: prefs.panelRevision || 1, tabs: prefs.panelTabs || initialTabs() }
}
export function validateSidebar(tabs: PanelTab[], pages: Summary[]) {
  if (!Array.isArray(tabs) || !tabs.length || tabs.length > 12)
    throw Error('Keep between one and twelve sidebar tabs.')
  if (new Set(tabs.map((t) => t.id)).size !== tabs.length)
    throw Error('Each sidebar tab must have a different ID.')
  const index = new Map(pages.map((p) => [p.id, p]))
  for (const tab of tabs) {
    if (
      !/^[a-zA-Z0-9_-]{1,100}$/.test(tab.id) ||
      typeof tab.name !== 'string' ||
      !tab.name.trim() ||
      tab.name.length > 40 ||
      !symbols.includes(tab.icon)
    )
      throw Error('Choose a name, ID and icon for each tab.')
    if (
      !Array.isArray(tab.shortcuts) ||
      !Array.isArray(tab.sections) ||
      tab.shortcuts.some((k) => !shortcuts.includes(k)) ||
      tab.sections.some((k) => !sections.includes(k))
    )
      throw Error('Unknown shortcut or section.')
    if (
      new Set(tab.shortcuts).size !== tab.shortcuts.length ||
      new Set(tab.sections).size !== tab.sections.length
    )
      throw Error('A shortcut or section is repeated.')
    if (!tab.shortcuts.length && !tab.sections.length) throw Error('Choose at least one shortcut or section.')
    if (tab.links) {
      if (!Array.isArray(tab.links) || tab.links.length > 60)
        throw Error('Use up to 60 pinned links per tab.')
      const unique = new Set<string>()
      for (const l of tab.links) {
        const p = index.get(l.page)
        const key = l.page + '#' + (l.view || '')
        if (!p || p.trashed || p.template || (l.view && !p.db?.views.some((v) => v.id === l.view)))
          throw Error('A pinned page or view is unavailable. Remove its link first.')
        if (unique.has(key)) throw Error('A pinned link is repeated.')
        unique.add(key)
      }
    }
  }
  return tabs
}
