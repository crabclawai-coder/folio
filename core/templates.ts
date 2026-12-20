import {
  addDays,
  computedTypes,
  today,
  type Block,
  type Database,
  type Page,
  type Summary,
  type Values,
} from './types'

export type RowChoice = {
  view?: string
  template?: string | null
  expected: number
  templateRevision?: number
  existing?: { id: string; rev: number }
  copyAsTemplate?: boolean
  title?: string
  props?: Values
}
export function defaultChoice(db: Database, viewId?: string) {
  const view = viewId ? db.views.find((v) => v.id === viewId) : undefined
  if (viewId && !view) throw Error('Choose an existing view')
  return view?.defaultTemplate === undefined ? (db.defaultTemplate ?? null) : view.defaultTemplate
}
export function templateSetting(
  database: Page | Summary,
  templates: Summary[],
  selection: string | null,
  viewId?: string,
  inherit = false,
) {
  const config = structuredClone(database.db)
  if (!config) throw Error('Choose a database')
  if (
    selection &&
    !templates.some(
      (p) => p.id === selection && p.template && p.parent === database.id && !p.trashed && p.kind === 'row',
    )
  )
    throw Error('Choose a template from this database')
  if (inherit && (!viewId || selection !== null)) throw Error('Only a view can inherit its database default')
  if (viewId) {
    const view = config.views.find((v) => v.id === viewId)
    if (!view) throw Error('Choose an existing view')
    if (inherit) delete view.defaultTemplate
    else view.defaultTemplate = selection
  } else if (selection) config.defaultTemplate = selection
  else delete config.defaultTemplate
  return config
}
export function emptyRow(row: Pick<Page, 'blocks'>) {
  return row.blocks.every(
    (b) =>
      b.type === 'paragraph' &&
      !b.children?.length &&
      (Array.isArray(b.content) ? b.content.every((s) => s.type === 'text' && s.text === '') : !b.content),
  )
}
export function completeValues(db: Database, props: Values) {
  const names = new Set(db.fields.filter((f) => !computedTypes.includes(f.type)).map((f) => f.name))
  return Object.fromEntries(Object.entries(props).filter(([k]) => names.has(k)))
}
export function templateContent(source: Page, owner: string, day = today(), db?: Database) {
  const values: Record<string, string> = {
    today: day,
    tomorrow: addDays(day, 1),
    yesterday: addDays(day, -1),
    me: owner,
  }
  const expand = (s: string) => s.replace(/\{\{(today|tomorrow|yesterday|me)\}\}/g, (_, key) => values[key])
  const doc = structuredClone(source)
  doc.title = expand(doc.title)
  const replace = (value: unknown) => {
    if (Array.isArray(value)) {
      for (const item of value) replace(item)
      return
    }
    if (!value || typeof value !== 'object') return
    const node = value as Record<string, unknown>
    if (node.type === 'text' && typeof node.text === 'string') node.text = expand(node.text)
    else for (const key of ['content', 'rows', 'cells']) if (key in node) replace(node[key])
  }
  const visit = (blocks: Block[]) => {
    for (const b of blocks) {
      if (b.type !== 'codeBlock') {
        if (typeof b.content === 'string') b.content = expand(b.content)
        else replace(b.content)
      }
      if (b.children) visit(b.children)
    }
  }
  visit(doc.blocks)
  for (const field of db?.fields || []) {
    const value = doc.props[field.name]
    if (field.type === 'text' && typeof value === 'string') doc.props[field.name] = expand(value)
  }
  return doc
}
