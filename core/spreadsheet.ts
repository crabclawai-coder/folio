import Papa from 'papaparse'
import { createHash } from 'node:crypto'
import type { Workspace } from './store'
import { typed, validateDatabase } from './compute'
import { cleanId, computedTypes, stringValue, type Field, type Values, type Value } from './types'
export const importTypes = [
  'text',
  'number',
  'date',
  'checkbox',
  'select',
  'multi_select',
  'url',
  'email',
  'phone',
  'person',
] as const
export type Mapping = string | null | { name: string; type: (typeof importTypes)[number] }
export type Sheet = {
  text: string
  separator?: 'auto' | 'comma' | 'tab' | 'semicolon'
  header?: boolean
  columns?: Mapping[]
  skip_duplicate_titles?: boolean
  day_first?: boolean
  view_id?: string
}
const normal = (name: string) => name.trim().toLocaleLowerCase('en-GB')
export function parseSheet(input: Sheet) {
  if (typeof input.text !== 'string' || !input.text.trim()) throw Error('Choose a CSV or paste rows first.')
  if (Buffer.byteLength(input.text) > 4 * 1024 * 1024) throw Error('Use up to 4 MiB at a time.')
  if (input.text.includes('\0')) throw Error('Use UTF-8 text.')
  const delimiter = { auto: '', comma: ',', tab: '\t', semicolon: ';' }[input.separator ?? 'auto']
  const result = Papa.parse<string[]>(input.text.replace(/^\uFEFF/, ''), {
    delimiter,
    skipEmptyLines: 'greedy',
    delimitersToGuess: [',', '\t', ';'],
  })
  if (result.errors.some((e) => e.type === 'Quotes')) throw Error('Check quotation marks in the source data.')
  const count = result.data[0]?.length
  if (!count || count > 160) throw Error('Choose a file with 1 to 160 columns.')
  const start = input.header === false ? 0 : 1
  const rows = result.data.slice(start)
  if (!rows.length) throw Error('Include at least one row of data or untick the headings option.')
  if (rows.length > 5000 || rows.length * count > 150000)
    throw Error('Choose up to 5,000 rows and 150,000 cells at a time.')
  const headers = result.data[0].map((s, i) => (start ? s.trim() : '') || 'Column ' + (i + 1))
  if (headers.some((n) => n.length > 500))
    throw Error('Check the first row. A column heading exceeds 500 characters.')
  return {
    rows,
    headers,
    start,
    separator: result.meta.delimiter === '\t' ? 'tab' : result.meta.delimiter === ';' ? 'semicolon' : 'comma',
  }
}
function parseValue(
  f: Field,
  raw: string,
  dayFirst: boolean,
  relation: (field: Field, value: string) => string[],
): Value {
  const v = raw.trim()
  if (!v) return null
  switch (f.type) {
    case 'text':
      return raw
    case 'date': {
      const uk = dayFirst && v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
      return uk ? uk[3] + '-' + uk[2].padStart(2, '0') + '-' + uk[1].padStart(2, '0') : v
    }
    case 'number': {
      const n = v.replace(/^[£€$]\s*/, '')
      if (!/^[+-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(n))
        throw Error('Enter a number in ' + f.name + '.')
      const num = Number(n.replaceAll(',', ''))
      if (!Number.isFinite(num) || !Number.isSafeInteger(Math.trunc(num)))
        throw Error('Keep ' + f.name + ' as text to preserve this number.')
      return num
    }
    case 'checkbox':
      if (/^(?:yes|true|1|checked|✓|y)$/i.test(v)) return true
      if (/^(?:no|false|0|unchecked|n)$/i.test(v)) return false
      throw Error('Use yes or no in ' + f.name + '.')
    case 'multi_select':
      return v
        .split(/[,;]/)
        .map((x) => x.trim())
        .filter(Boolean)
    case 'relation':
      return relation(f, v)
    default:
      return v
  }
}
function plan(db: Workspace, id: string, input: Sheet) {
  const owner = db.get(id)
  if (!owner.db || owner.locked) throw Error('Choose an unlocked database.')
  const schema = structuredClone(owner.db)
  const { rows, headers, start, separator } = parseSheet(input)
  const shown = input.view_id ? schema.views.find((v) => v.id === input.view_id) : undefined
  if (input.view_id && !shown) throw Error('This view has changed. Reopen the import.')
  const fields = schema.fields.filter((f) => !computedTypes.includes(f.type) && f.type !== 'files')
  const destinations = [schema.title, ...fields.map((f) => f.name)]
  const byName = new Map(destinations.map((k) => [normal(k), k]))
  const anyField = new Set(schema.fields.map((f) => normal(f.name)))
  const positional = [schema.title, ...(shown?.visible ?? schema.fields.map((f) => f.name))]
  const names = (start ? headers : headers.map((_, i) => positional[i] ?? '')).map(
    (h) => byName.get(normal(h)) ?? null,
  )
  if (start && !names.includes(schema.title)) {
    const suggestion = headers.findIndex(
      (h, i) => !names[i] && !anyField.has(normal(h)) && /^(?:name|title|task|project)$/i.test(h),
    )
    if (suggestion !== -1) names[suggestion] = schema.title
    else if (!names[0] && !anyField.has(normal(headers[0]))) names[0] = schema.title
  }
  const columns = input.columns ?? names
  if (columns.length !== headers.length) throw Error('Match one destination or Skip to every source column.')
  const problems: string[] = []
  let errors = 0
  const issue = (message: string) => {
    errors++
    if (problems.length < 12) problems.push(message)
  }
  const added: Field[] = []
  const mapped = columns.map((column, i) => {
    if (column === null) return null
    if (typeof column === 'string') {
      if (!destinations.includes(column)) {
        issue('Choose a valid destination for ' + headers[i] + '.')
        return null
      }
      return column
    }
    const name = column.name?.trim()
    if (!name || !importTypes.includes(column.type) || name.length > 200 || /[\0\r\n]/.test(name)) {
      issue('Check the new property for ' + headers[i] + '.')
      return null
    }
    const f: Field = { name, type: column.type }
    if (['select', 'multi_select'].includes(column.type))
      f.options = [
        ...new Set(
          rows.flatMap((row) =>
            (column.type === 'multi_select' ? (row[i] || '').split(/[,;]/) : [row[i] || ''])
              .map((x) => x.trim())
              .filter(Boolean),
          ),
        ),
      ].slice(0, 300)
    added.push(f)
    return name
  })
  const used = mapped.filter((s): s is string => s !== null)
  if (new Set(used.map(normal)).size !== used.length) issue('Each destination can be used only once.')
  if (!mapped.includes(schema.title)) issue('Choose a column for the title “' + schema.title + '”.')
  if (added.length) {
    schema.fields.push(...added)
    if (shown?.visible) shown.visible.push(...added.map((f) => f.name))
    try {
      validateDatabase(schema)
    } catch (e) {
      issue((e as Error).message)
    }
  }
  const rowsByDb = new Map<string, Map<string, string[]>>()
  function link(f: Field, v: string) {
    if (!f.relation) throw Error('Configure the target of ' + f.name + ' first.')
    let related = rowsByDb.get(f.relation)
    if (!related) {
      related = new Map()
      for (const p of db.children(f.relation)) {
        if (p.template) continue
        const title = 'name:' + normal(p.title)
        related.set(title, [...(related.get(title) || []), p.id])
        related.set('id:' + p.id, [p.id])
      }
      rowsByDb.set(f.relation, related)
    }
    const exact = (s: string) => related!.get('id:' + cleanId(s)) || related!.get('name:' + normal(s))
    const parts = exact(v)
      ? [v]
      : v
          .split(/[,;\n]/)
          .map((s) => s.trim())
          .filter(Boolean)
    if (!parts.length) throw Error('Enter a page in ' + f.name + '.')
    return parts.map((s) => {
      const match = exact(s)
      if (match?.length !== 1) throw Error('Use a unique related title or page ID in ' + f.name + '.')
      return match[0]
    })
  }
  const current = db.children(owner.id, true)
  const titles = new Set(current.filter((p) => !p.template && !p.trashed).map((p) => normal(p.title)))
  const titleIndex = mapped.indexOf(schema.title)
  const fieldsByName = new Map(schema.fields.map((f) => [f.name, f]))
  const inserts: { title: string; props: Values }[] = []
  const samples: { row: number; values: string[]; duplicate: boolean; invalid: boolean }[] = []
  let duplicates = 0,
    skipped = 0
  const invalidColumns = errors > 0
  for (const [i, row] of rows.entries()) {
    const number = i + start + 1
    const title = (row[titleIndex] || '').trim()
    const duplicate = !!title && titles.has(normal(title))
    const skip = duplicate && input.skip_duplicate_titles
    if (duplicate) duplicates++
    if (title) titles.add(normal(title))
    const before = errors
    let cells = row
    if (row.length !== headers.length)
      issue('Row ' + number + ' has ' + row.length + ' cells. Expected ' + headers.length + '.')
    else if (!invalidColumns && skip) skipped++
    else if (!invalidColumns) {
      try {
        if (title.length > 20000) throw Error('Shorten the title.')
        const values: Values = {}
        for (let j = 0; j < row.length; j++) {
          const name = mapped[j]
          if (name && name !== schema.title && row[j] !== '') {
            const field = fieldsByName.get(name)!
            values[name] = parseValue(field, row[j], !!input.day_first, link)
          }
        }
        const props = typed(values, schema, true)
        inserts.push({ title, props })
        if (i < 6)
          cells = row.map((value, j) => {
            const key = mapped[j]
            if (!key || fieldsByName.get(key)?.type === 'relation') return value
            return key === schema.title ? title : stringValue(props[key])
          })
      } catch (e) {
        issue('Row ' + number + ' · ' + (e as Error).message)
      }
    }
    if (i < 6)
      samples.push({
        row: number,
        values: cells.map((v) => v.slice(0, 120)),
        duplicate,
        invalid: before !== errors,
      })
  }
  const preview_id = errors
    ? null
    : createHash('sha256')
        .update(
          JSON.stringify([
            owner.id,
            owner.rev,
            current.map((p) => [p.id, p.rev]),
            input.text,
            columns.map((c) => (typeof c === 'object' && c ? [c.name, c.type] : c)),
            !!input.skip_duplicate_titles,
            shown?.id,
            inserts,
          ]),
        )
        .digest('hex')
  const preview = {
    id: owner.id,
    rev: owner.rev,
    preview_id,
    headers,
    columns,
    destinations,
    separator,
    rows: rows.length,
    ready: errors ? 0 : inserts.length,
    duplicates,
    skipped,
    errors,
    problems,
    samples,
    added: added.map((f) => f.name),
    ignored: headers.filter((_, i) => !mapped[i]),
    rules: schema.rules?.filter((r) => r.enabled && r.trigger === 'create').length ?? 0,
  }
  return { schema, preview, inserts, after: current.at(-1)?.order ?? 0 }
}
export const previewRows = (db: Workspace, id: string, input: Sheet) =>
  db.readSnapshot(() => plan(db, id, input).preview)
export type RowPreview = ReturnType<typeof previewRows>
export function importRows(db: Workspace, id: string, input: Sheet, revision: number, previewId: string) {
  return db.transaction(() => {
    const { schema, preview, inserts, after } = plan(db, id, input)
    if (preview.rev !== revision || !preview.preview_id || preview.preview_id !== previewId)
      throw Error('The data or destination changed. Check the preview again.')
    if (!inserts.length) throw Error('There are no new rows to add.')
    const owner = preview.added.length ? db.update(id, { db: schema }, revision) : db.get(id)
    const keys = inserts.map(
      (row, i) => db.create({ parent: owner.id, ...row, order: after + 1024 * (i + 1) }).id,
    )
    return {
      id: owner.id,
      rev: owner.rev,
      created: keys.length,
      skipped: preview.skipped,
      added: preview.added,
      ids: keys.slice(0, 100),
    }
  })
}
