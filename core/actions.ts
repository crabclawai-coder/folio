import type { Workspace } from './store'
import {
  type Values,
  type Page,
  type Value,
  type Database,
  today,
  addDays,
  stringValue,
  computedTypes,
  pageUrl,
} from './types'
import { calculator, savedRows, typed } from './compute'
import { locateBlock } from './content'
import { parseMarkdown } from './blocks'
import { createHash } from 'node:crypto'

export const stepKinds = ['set', 'add', 'child', 'edit', 'append', 'comment', 'open'] as const
export interface ButtonStep {
  type: (typeof stepKinds)[number]
  field?: string
  value?: string
  expression?: boolean
  database?: string
  view?: string
  page?: string
  title?: string
  text?: string
  open?: boolean
}
export function runButton(
  db: Workspace,
  key: string,
  property: string,
  expected: number,
  confirm?: string,
  blockId?: string,
) {
  function build() {
    const row = db.get(key)
    if (row.rev !== expected) throw Error('This row changed. Preview it again.')
    if ((!blockId && (row.kind !== 'row' || !row.parent)) || row.template || row.locked)
      throw Error('Choose a normal unlocked row.')
    const host = blockId ? row : db.get(row.parent!)
    let field = host.db?.fields.find((f) => f.type === 'button' && f.name === property)
    if (blockId) {
      const { item } = locateBlock(row.blocks, blockId)
      if (item.type !== 'button' || !item.props?.recipe || row.db)
        throw Error('Choose an action button on this page.')
      const config = JSON.parse(item.props.recipe)
      if (config.name !== property || !Array.isArray(config.steps)) throw Error('This action button changed.')
      field = { type: 'button', name: config.name, steps: config.steps, confirmation: config.confirmation }
    }
    if (!field || host.locked) throw Error('Choose a button in an unlocked database.')
    const steps = field.steps || []
    if (steps.length > 30) throw Error('Use no more than 30 steps.')
    const pages = db.list(),
      get = calculator(pages)
    const owner = db.prefs().user
    const expand = (s = '') =>
      s.replace(/\{\{([^{}]{1,160})\}\}/g, (_, k: string) => {
        switch (k) {
          case 'title':
            return row.title
          case 'id':
            return row.id
          case 'url':
            return pageUrl(row.id)
          case 'today':
            return today()
          case 'tomorrow':
            return addDays(today(), 1)
          case 'yesterday':
            return addDays(today(), -1)
          case 'me':
            return owner
        }
        if (!host.db?.fields.some((f) => f.name === k)) throw Error('Unknown variable ' + k)
        return stringValue(get(row, k))
      })
    const target = (step: ButtonStep) => {
      const next = step.database ? db.get(step.database) : host
      if (!next.db || next.locked) throw Error('Choose an unlocked target database.')
      return next as Page & { db: Database }
    }
    const values = (step: ButtonStep, config: Database): Values => {
      if (!step.field && step.type === 'add') return {}
      const field = config.fields.find((f) => f.name === step.field)
      if (!field || computedTypes.includes(field.type) || field.type === 'button' || field.type === 'files')
        throw Error('Choose an editable property.')
      const v: Value = step.expression ? get.calculate(row, step.value || '') : expand(step.value)
      if (
        field.type === 'checkbox' &&
        !['true', 'false', '1', '0', 'yes', 'no', 'checked', 'unchecked', ''].includes(
          String(v ?? '').toLowerCase(),
        )
      )
        throw Error('Use true or false for a checkbox.')
      const result = typed({ [field.name]: v }, config, true)
      if (field.type === 'relation')
        for (const id of (result[field.name] || []) as string[]) {
          const related = db.get(id)
          if (related.parent !== field.relation || related.template)
            throw Error('Choose a row in the related database.')
        }
      return result
    }
    const changes = new Map<
      string,
      { id: string; title: string; rev: number; props: Values; append: string[] }
    >()
    const edit = (p: Page | (typeof pages)[number]) => {
      if (p.locked || p.template || p.trashed) throw Error('A target row is locked or unavailable.')
      if (!changes.has(p.id))
        changes.set(p.id, { id: p.id, title: p.title, rev: p.rev, props: {}, append: [] })
      return changes.get(p.id)!
    }
    if (field.set && Object.keys(field.set).length)
      Object.assign(edit(row).props, typed(field.set, host.db!, true))
    const additions: {
      parent: string
      rev: number
      databaseTitle: string
      title: string
      markdown: string
      props: Values
      open: boolean
    }[] = []
    const comments: string[] = []
    let openId = ''
    for (const step of steps) {
      switch (step.type) {
        case 'child':
          additions.push({
            parent: row.id,
            rev: row.rev,
            databaseTitle: row.title,
            title: expand(step.title) || 'Untitled',
            markdown: expand(step.text),
            props: {},
            open: !!step.open,
          })
          break
        case 'set':
          if (blockId) throw Error('Edit row properties using a database button.')
          Object.assign(edit(row).props, values(step, host.db!))
          break
        case 'append':
          if (!step.text?.trim()) throw Error('Add a block to insert.')
          edit(row).append.push(expand(step.text))
          break
        case 'comment':
          if (!step.text?.trim()) throw Error('Write a comment.')
          comments.push(expand(step.text))
          break
        case 'open':
          openId = db.get(step.page || row.id).id
          break
        case 'add': {
          const dest = target(step)
          additions.push({
            parent: dest.id,
            rev: dest.rev,
            databaseTitle: dest.title,
            title: expand(step.title) || 'Untitled',
            markdown: expand(step.text),
            props: values(step, dest.db),
            open: !!step.open,
          })
          break
        }
        case 'edit': {
          const dest = target(step),
            view = dest.db.views.find((v) => v.id === step.view)
          if (!view || ['dashboard', 'form', 'combined'].includes(view.type))
            throw Error('Choose a single database view of rows to edit.')
          const selected = savedRows(
            pages.filter((p) => p.kind === 'row' && !p.template && p.parent === dest.id),
            view,
            get,
          )
          if (selected.length > 200) throw Error('Narrow the saved view to 200 rows or fewer.')
          const patch = values(step, dest.db)
          for (const p of selected) Object.assign(edit(p).props, patch)
          break
        }
        default:
          throw Error('Unknown button action.')
      }
    }
    if (changes.size > 200) throw Error('Select up to 200 rows per button.')
    if (!changes.size && !additions.length && !openId && !comments.length)
      throw Error('No actions match. Check the button and its target views.')
    const rows = [...changes.values()]
    const plan = {
      id: row.id,
      rev: row.rev,
      property,
      databaseRevision: host.rev,
      blockId,
      rows,
      additions,
      comments,
      openId,
      confirmation: expand(field.confirmation),
      serial: db.serial,
    }
    return { ...plan, token: createHash('sha256').update(JSON.stringify(plan)).digest('hex') }
  }
  if (!confirm) return db.readSnapshot(build)
  return db.transaction(() => {
    const plan = build()
    if (confirm !== plan.token) throw Error('The workspace or button changed. Check a new preview.')
    for (const c of plan.rows) {
      const previous = db.get(c.id)
      db.update(
        c.id,
        {
          ...(Object.keys(c.props).length ? { props: c.props } : {}),
          ...(c.append.length
            ? { blocks: [...previous.blocks, ...c.append.flatMap((s) => parseMarkdown(s))] }
            : {}),
        },
        c.rev,
      )
    }
    let open = plan.openId
    const added = plan.additions.map((a) => {
      const p = db.create({ parent: a.parent, title: a.title, markdown: a.markdown, props: a.props })
      if (a.open) open = p.id
      return { id: p.id, title: p.title }
    })
    for (const msg of plan.comments) db.comment(plan.id, msg)
    return { changed: plan.rows.length, added, comments: plan.comments.length, open }
  })
}
