/** The desktop client, importer and MCP server share this model. */
import type { Plot } from './reports'
export type Value = string | string[] | boolean | number | null
export type Values = Record<string, Value>
export type Block = {
  type: string
  id?: string
  props?: Record<string, any>
  content?: any
  children?: Block[]
}
export const fieldTypes = [
  'text',
  'number',
  'select',
  'multi_select',
  'status',
  'date',
  'person',
  'checkbox',
  'url',
  'email',
  'phone',
  'files',
  'relation',
  'rollup',
  'formula',
  'created_time',
  'last_edited_time',
  'created_by',
  'last_edited_by',
  'id',
  'button',
] as const
export type FieldType = (typeof fieldTypes)[number]
export const computedTypes: FieldType[] = [
  'created_time',
  'last_edited_time',
  'created_by',
  'last_edited_by',
  'id',
  'rollup',
  'formula',
  'button',
]
export const rollups = [
  'count',
  'filled',
  'empty',
  'percent_empty',
  'percent_filled',
  'unique',
  'show',
  'show_unique',
  'sum',
  'average',
  'median',
  'min',
  'max',
  'range',
  'checked',
  'unchecked',
  'percent_checked',
  'percent_unchecked',
  'date_span',
] as const
export interface Field {
  steps?: import('./actions').ButtonStep[]
  confirmation?: string
  goal?: number
  autofill?: import('./autofill').FillOptions
  name: string
  type: FieldType
  options?: string[]
  colours?: Record<string, string>
  complete?: string[]
  relation?: string
  paired?: string
  source?: string
  target?: string
  aggregation?: (typeof rollups)[number]
  formula?: string
  format?: string
  set?: Values
}
export const viewTypes = [
  'table',
  'board',
  'list',
  'gallery',
  'calendar',
  'timeline',
  'chart',
  'dashboard',
  'combined',
  'form',
  'map',
] as const
export type ViewType = (typeof viewTypes)[number]
export const operators = [
  'is',
  'is not',
  'one of',
  'none of',
  'contains',
  'excludes',
  'starts with',
  'ends with',
  'before',
  'after',
  'greater than',
  'less than',
  'at least',
  'at most',
  'empty',
  'not empty',
  'today',
  'yesterday',
  'tomorrow',
  'last week',
  'this week',
  'next week',
  'this month',
  'last 7 days',
  'next 7 days',
  'last 30 days',
  'next 30 days',
  'overdue',
] as const
export type Filter = { field: string; op: (typeof operators)[number]; value?: Value }
export type FilterNode = Filter | FilterGroup
export type FilterGroup = { match: 'and' | 'or'; filters: FilterNode[] }
export const filterWithoutValue = (op: Filter['op']) => operators.indexOf(op) >= operators.indexOf('empty')
export type Sort = { field: string; desc?: boolean }
export const highlightColours = [
  'blue',
  'green',
  'orange',
  'violet',
  'pink',
  'teal',
  'red',
  'yellow',
  'grey',
] as const
export type Highlight = FilterGroup & { colour: (typeof highlightColours)[number] }
export interface FormQuestion {
  field: string
  label?: string
  help?: string
  presentation?: 'default' | 'list' | 'long'
  when?: { field: string; is: string }
}
export interface FormOptions {
  heading?: string
  description?: string
  button?: string
  confirmation?: string
  questions?: FormQuestion[]
}
export interface View extends Plot {
  widgets?: import('./reports').Widget[]
  form?: FormOptions
  highlights?: Highlight[]
  freezeTitle?: boolean
  id: string
  sourcePage?: string
  sources?: { database: string; view?: string }[]
  name: string
  type: ViewType
  group?: string
  subgroup?: string
  groupOrder?: string[]
  groupSort?: 'manual' | 'ascending' | 'descending'
  hiddenGroups?: string[]
  hideEmpty?: boolean
  rowOrder?: string[]
  date?: string
  end?: string
  visible?: string[]
  filters?: FilterNode[]
  match?: 'and' | 'or'
  sorts?: Sort[]
  widths?: Record<string, number>
  metric?: string
  required?: string[]
  summary?: Record<string, string>
  collapsed?: string[]
  hierarchy?: 'flat' | 'nested' | 'parents'
  defaultTemplate?: string | null
  openIn?: 'page' | 'centre' | 'side'
  wrap?: boolean
}
export interface Rule {
  expressions?: string[]
  append?: string
  alertMinutes?: number
  pin?: boolean
  where?: FilterGroup
  id: string
  trigger: 'create' | 'change'
  field?: string
  value?: Value
  set: Values
  enabled: boolean
}
export interface Database {
  planning?: import('./sprints').Planning
  meetings?: import('./meetings').MeetingFields
  layout?: import('./layout').RecordLayout
  title: string
  collection?: string
  fields: Field[]
  views: View[]
  rules?: Rule[]
  task?: boolean
  taskLinks?: { parent?: string | null; dependency?: string | null }
  defaultTemplate?: string
  templates?: { name: string; blocks: Block[]; props: Values }[]
}
export type PageKind = 'page' | 'database' | 'row' | 'meeting' | 'event'
export interface Page {
  id: string
  title: string
  kind: PageKind
  parent: string | null
  icon: string
  cover: string
  coverFocus?: import('./art').Focus
  order: number
  props: Values
  blocks: Block[]
  db?: Database
  created: string
  updated: string
  createdBy: string
  updatedBy: string
  rev: number
  trashed: string | null
  favourite: boolean
  locked: boolean
  wide: boolean
  small: boolean
  font: 'default' | 'serif' | 'mono'
  source?: string
  review?: import('./wiki').PageReview
  skill?: import('./skills').SkillOptions
  titleLinks?: { url: string; label: string }[]
  template?: boolean
  folder?: boolean
  meeting?: boolean
  reminder?: string | null
  links?: { id: string; view?: string }[]
}
export type Summary = Omit<Page, 'blocks'> & {
  preview: string
  image?: string
  dates?: import('./mentions').DateReference[]
}
export type PageInput = Partial<Omit<Page, 'rev' | 'trashed'>> & {
  markdown?: string
  databaseRevision?: number
}
export type Patch = Partial<
  Pick<
    Page,
    | 'parent'
    | 'order'
    | 'title'
    | 'icon'
    | 'cover'
    | 'coverFocus'
    | 'blocks'
    | 'favourite'
    | 'locked'
    | 'wide'
    | 'small'
    | 'font'
    | 'props'
    | 'db'
    | 'links'
    | 'template'
    | 'reminder'
  >
>
export interface Comment {
  id: string
  page: string
  parent: string | null
  author: string
  text: string
  quote: string
  block?: string
  time: string
  edited?: string
  resolved: boolean
  reactions?: string[]
  suggestion?: string
  accepted?: boolean
}
export interface Preferences {
  meetingDatabase?: string | null
  panelTabs?: import('./sidebar').PanelTab[]
  panelRevision?: number
  name: string
  user: string
  theme: 'light' | 'dark' | 'system'
  start: string
  recent: string[]
  expanded: string[]
  sidebar: number
  readAt: string
  pinned: string[]
  last?: string
  dismissed?: string[]
}
export interface Index {
  pages: Summary[]
  prefs: Preferences
  serial: number
  comments: Comment[]
  path: string
  ai: boolean
  speech?: boolean
}
export interface SearchHit {
  verification?: import('./wiki').ReviewState
  id: string
  title: string
  kind: PageKind
  icon: string
  parent: string | null
  preview: string
  updated: string
  view?: string
  block?: string
}
export type SearchOptions = {
  verification?: import('./wiki').ReviewState
  titleOnly?: boolean
  favourite?: boolean
  author?: string
  after?: string
  before?: string
  contains?: 'attachment' | 'checklist' | 'comment'
  order?: 'relevance' | 'updated' | 'created' | 'title'
}
export const uid = () => crypto.randomUUID() as string
export const now = () => new Date().toISOString()
export const today = (d = new Date()) =>
  [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-')
export const addDays = (day: string, n: number) => {
  const d = new Date(day.slice(0, 10) + 'T12:00:00')
  d.setDate(d.getDate() + n)
  return today(d)
}
export const stringValue = (v: Value | undefined) => (Array.isArray(v) ? v.join(', ') : String(v ?? ''))
export function formatNumber(value: number, format?: string) {
  if (format === 'percent')
    return new Intl.NumberFormat('en-GB', { style: 'percent', maximumFractionDigits: 3 }).format(value)
  if (format === 'pound')
    return new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(value)
  return String(value)
}
export const titleCase = (name: string) => name.slice(0, 1).toUpperCase() + name.slice(1).replaceAll('_', ' ')
export const pageUrl = (id: string) => 'folio://page/' + id
export const blockInLink = (s: string) =>
  s.match(/^folio:\/\/page\/[\w-]{1,120}(?:\?v=[\w-]{1,120})?#([\w-]{1,120})$/i)?.[1]
export const linkedUrl = (id: string, view?: string, block?: string) =>
  pageUrl(id) + (view ? '?v=' + view : '') + (block ? '#' + block : '')
export const isPageLink = (s: string) =>
  /^folio:\/\/page\/[\w-]{1,120}(?:\?v=[\w-]{1,120})?(?:#[\w-]{1,120})?$/i.test(s)
export const cleanId = (s: string) => {
  if (/^(?:view|collection):\/\//i.test(s))
    return s
      .slice(s.indexOf('//') + 2)
      .split(/[/?#]/)[0]
      .replaceAll('-', '')
      .toLowerCase()
  if (/^https?:\/\/(?:[\w-]+\.)?notion\.(?:so|com|site)\//i.test(s)) {
    const id = s.split(/[?#]/)[0].match(/[a-f0-9]{8}-?(?:[a-f0-9]{4}-?){3}[a-f0-9]{12}(?=\/?$)/i)
    if (id) return id[0].replaceAll('-', '').toLowerCase()
  }
  return s.replace(/^folio:\/\/(page|database)\//, '').split(/[?#]/)[0]
}
export function sourceView(s: string, db?: Database) {
  if (!db) return undefined
  const query = s.match(/[?&]v=([\w-]{1,120})(?=[&#]|$)/i)
  const key = cleanId(s)
  const explicit = query?.[1].replaceAll('-', '').toLowerCase() ?? key
  return (
    db.views.find((v) => v.id === query?.[1] || v.id.replaceAll('-', '').toLowerCase() === explicit)?.id ??
    db.views.find((v) => v.sourcePage === key)?.id
  )
}
export type ChecklistItem = {
  page: string
  block: string
  rev: number
  title: string
  text: string
  checked: boolean
  locked: boolean
}
export function makeView(type: ViewType, fields: Field[], name = titleCase(type)): View {
  const group =
    fields.find((f) => f.type === 'status') ??
    fields.find((f) => ['select', 'person', 'checkbox', 'multi_select'].includes(f.type))
  const dates = fields.filter((f) => f.type === 'date')
  return {
    id: uid(),
    name,
    type,
    group: ['board', 'chart', 'dashboard'].includes(type) ? group?.name : undefined,
    date: dates[0]?.name,
    end: dates[1]?.name,
  }
}
export function newDatabase(task = false): Database {
  const fields: Field[] = task
    ? [
        { name: 'Status', type: 'status', options: ['Not started', 'In progress', 'Done'] },
        { name: 'Priority', type: 'select', options: ['High', 'Medium', 'Low'] },
        { name: 'Due', type: 'date' },
        { name: 'Owner', type: 'person' },
        { name: 'Tags', type: 'multi_select', options: [] },
      ]
    : [{ name: 'Tags', type: 'multi_select', options: [] }]
  const types: ViewType[] = task ? ['table', 'board', 'calendar', 'timeline'] : ['table']
  return { title: task ? 'Task' : 'Name', fields, task, views: types.map((t) => makeView(t, fields)) }
}
export function defaultPrefs(user = 'Me'): Preferences {
  return {
    name: user === 'Me' ? 'My workspace' : user + '’s workspace',
    user,
    theme: 'system',
    start: 'home',
    recent: [],
    expanded: [],
    sidebar: 246,
    readAt: now(),
    pinned: [],
  }
}
export const taskState = (p: Pick<Page, 'props'>, db?: Database) => {
  const field = db?.fields.find((f) => f.type === 'status') ?? db?.fields.find((f) => f.type === 'checkbox')
  const v = field ? p.props[field.name] : p.props.Status
  return {
    field,
    done:
      v === true ||
      !!field?.complete?.includes(stringValue(v)) ||
      /^(done|completed?|closed|shipped|finished|released|live|verified|cancelled|resolved|passed|archived)$/i.test(
        stringValue(v),
      ),
    value: v,
  }
}
export function isTaskDb(p?: Pick<Page, 'db' | 'title'>) {
  return Boolean(
    p?.db &&
    (p.db.task ?? (p.db.fields.some((f) => f.type === 'status') || /tasks?|backlog|to.do/i.test(p.title))),
  )
}
export const dateValue = (p: Pick<Page, 'props'>, db?: Database) =>
  stringValue(
    p.props[
      (
        db?.fields.find((f) => f.type === 'date' && /due/i.test(f.name)) ??
        db?.fields.find((f) => f.type === 'date')
      )?.name ?? 'Date'
    ],
  )
    .split('/')
    .at(-1)!
export function isLocalFile(link: string) {
  return /^folio-asset:\/\/files\/[a-f0-9-]{32,36}(\/|$)/i.test(link)
}
export function isLink(link: string) {
  return /^(https?:\/\/|mailto:|tel:|folio:\/\/(?:page|date)\/|folio-asset:\/\/files\/)/i.test(link)
}
