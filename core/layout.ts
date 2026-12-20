import type { Database, Value } from './types'

export interface PropertyGroup {
  title: string
  fields: string[]
  panel?: boolean
  collapsed?: boolean
}
export interface RecordLayout {
  pinned: string[]
  primary: string[]
  sections: PropertyGroup[]
  hidden: string[]
  hideEmpty: string[]
  panel?: boolean
  compact?: boolean
}
export function blankLayout(db: Database): RecordLayout {
  return { pinned: [], primary: db.fields.map((f) => f.name), sections: [], hidden: [], hideEmpty: [] }
}
/** A layout controls presentation only. Properties added later appear in the main group. */
export function completeLayout(db: Database, setting = db.layout): RecordLayout {
  if (!setting) return blankLayout(db)
  const copy = structuredClone(setting)
  if (
    !Array.isArray(copy.sections) ||
    copy.sections.length > 100 ||
    !Array.isArray(copy.pinned) ||
    copy.pinned.length > 15
  )
    throw Error('Keep up to 15 pinned properties and 100 sections')
  const titles = new Set<string>()
  const groups = [copy.pinned, copy.primary, copy.hidden]
  for (const s of copy.sections) {
    if (!s || typeof s.title !== 'string' || !s.title.trim() || s.title.length > 100)
      throw Error('Give every section a name up to 100 characters')
    const name = s.title.trim().toLowerCase()
    if (titles.has(name)) throw Error('Choose a different name for each section')
    titles.add(name)
    groups.push(s.fields)
  }
  const names = new Set(db.fields.map((f) => f.name))
  const used = new Set<string>()
  for (const group of groups) {
    if (!Array.isArray(group)) throw Error('Choose a list of properties')
    for (const name of group) {
      if (!names.has(name)) throw Error('The layout includes an unknown property')
      if (used.has(name)) throw Error('Place each property only once')
      used.add(name)
    }
  }
  if (
    !Array.isArray(copy.hideEmpty) ||
    copy.hideEmpty.some((k) => !names.has(k)) ||
    new Set(copy.hideEmpty).size !== copy.hideEmpty.length
  )
    throw Error('Check the hide when empty settings')
  for (const k of names) if (!used.has(k)) copy.primary.push(k)
  return copy
}
export function layoutLists(spec: RecordLayout) {
  return [spec.pinned, spec.primary, ...spec.sections.map((s) => s.fields), spec.hidden]
}
export function renameLayout(spec: RecordLayout, from: string, to: string) {
  for (const list of [...layoutLists(spec), spec.hideEmpty]) {
    const at = list.indexOf(from)
    if (at !== -1) list[at] = to
  }
}
export function moveProperty(spec: RecordLayout, name: string, target: number, before?: string) {
  const copy = structuredClone(spec)
  const lists = layoutLists(copy)
  const source = lists.find((l) => l.includes(name))
  const dest = lists[target]
  if (!source || !dest) throw Error('Choose a property and a section')
  if (before === name && source === dest) return spec
  if (target === 0 && source !== dest && dest.length >= 15) throw Error('You can pin up to 15 properties')
  source.splice(source.indexOf(name), 1)
  const at = before ? dest.indexOf(before) : -1
  dest.splice(at < 0 ? dest.length : at, 0, name)
  return copy
}
export const emptyProperty = (v?: Value) =>
  v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0)
export function visibleLayout(
  spec: RecordLayout,
  value: (field: string) => Value | undefined,
  options: { panel?: boolean; reveal?: boolean; query?: string } = {},
) {
  const query = options.query?.trim().toLocaleLowerCase('en-GB')
  const match = (k: string) =>
    query
      ? k.toLocaleLowerCase('en-GB').includes(query)
      : !!options.reveal || !spec.hideEmpty.includes(k) || !emptyProperty(value(k))
  if (query)
    return {
      pinned: [],
      primary: layoutLists(spec).flat().filter(match),
      sections: [] as PropertyGroup[],
      hidden: [],
    }
  return {
    pinned: options.panel ? [] : spec.pinned.filter(match),
    primary: !!options.panel === !!spec.panel ? spec.primary.filter(match) : [],
    sections: spec.sections
      .filter((g) => !!g.panel === !!options.panel)
      .map((g) => ({ ...g, fields: g.fields.filter(match) }))
      .filter((g) => g.fields.length),
    hidden: options.reveal ? spec.hidden : [],
  }
}
export function layoutHasPanel(spec: RecordLayout) {
  return !!(spec.panel && spec.primary.length) || spec.sections.some((s) => s.panel && s.fields.length > 0)
}
