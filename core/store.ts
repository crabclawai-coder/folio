import { combine } from './combined'
import { defaultChoice, emptyRow, templateContent, completeValues, type RowChoice } from './templates'
import { dateReferences, markPage, type DateEdit } from './mentions'
import { renameLayout } from './layout'
import { skillSettings, type SkillOptions } from './skills'
import { checkFocus } from './art'
import { flagEditedReview, reviewState, setReview, type ReviewChange } from './wiki'
import { editPassage, findPassage, locateBlock } from './content'
import { sidebarState, validateSidebar, type PanelTab } from './sidebar'
import { formula, renameFormula } from './formula'
import { assertPairingUnchanged, linkValues } from './relations'
import { projectFields, outlineRows, validateProjectEdits, type ProjectOptions } from './projects'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import {
  mkdirSync,
  chmodSync,
  existsSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  statSync,
  renameSync,
} from 'node:fs'
import { join, basename } from 'node:path'
import { homedir } from 'node:os'
import { createHash } from 'node:crypto'
import {
  blocksText,
  cloneBlocks,
  describeBlock,
  editBlock,
  parseMarkdown,
  validatedBlocks,
  walkBlocks,
} from './blocks'
import { sourceView, today, type ChecklistItem } from './types'
import { calculator, filterRules, matches, queryRows, rowDefaults, typed, validateDatabase } from './compute'
import {
  cleanId,
  blockInLink,
  defaultPrefs,
  newDatabase,
  now,
  pageUrl,
  stringValue,
  uid,
  type Comment,
  type Database,
  type Page,
  type PageInput,
  type Patch,
  type Preferences,
  type SearchHit,
  type SearchOptions,
  type Summary,
  type Values,
  type View,
} from './types'

export const defaultRoot = () =>
  process.env.FOLIO_HOME || join(homedir(), 'Library', 'Application Support', 'Folio', 'Workspace')
function stringify(data: unknown) {
  return JSON.stringify(data)
}
function asJson<T>(row: any): T {
  return JSON.parse(row.data) as T
}
export type Attachment = { id: string; name: string; type: string; size: number; hash: string }
export const fileUrl = (f: Attachment) =>
  'folio-asset://files/' +
  f.id +
  '/' +
  encodeURIComponent(f.name).replaceAll('(', '%28').replaceAll(')', '%29')
// Only internal references change during a duplicate or a non-destructive restore.
// Text, external URLs and identifiers quoted in the body must stay as the author wrote them.
export function remapReferences<T>(object: T, replacements: Map<string, string>): T {
  return JSON.parse(JSON.stringify(object), function (key, value) {
    if (typeof value !== 'string') return value
    if (key === 'recipe' && value.startsWith('{')) {
      try {
        const settings = JSON.parse(value)
        if (Array.isArray(settings.steps))
          for (const step of settings.steps)
            for (const k of ['database', 'page'])
              if (replacements.has(step[k])) step[k] = replacements.get(step[k])
        return JSON.stringify(settings)
      } catch {
        return value
      }
    }
    if (
      ((key === 'source' && this.kind && this.id) ||
        [
          'id',
          'parent',
          'page',
          'relation',
          'event',
          'defaultTemplate',
          'meetingDatabase',
          'database',
        ].includes(key) ||
        Array.isArray(this)) &&
      replacements.has(value)
    )
      return replacements.get(value)
    if (key === 'trashed' && value.includes('#'))
      return value.replace(/#([\w-]+)$/, (_, id) => '#' + (replacements.get(id) ?? id))
    return value.replace(
      /(folio:\/\/page\/|folio-asset:\/\/files\/)([\w-]+)/g,
      (_, base, id) => base + (replacements.get(id) ?? id),
    )
  })
}
export const allowedPatch = new Set([
  'parent',
  'order',
  'title',
  'icon',
  'cover',
  'coverFocus',
  'blocks',
  'favourite',
  'locked',
  'wide',
  'small',
  'font',
  'props',
  'db',
  'links',
  'template',
  'reminder',
])
const text = (x: unknown) => (typeof x === 'string' ? x : '')
const norm = (s: string) => s.replaceAll('-', '').toLowerCase()
export function compact(p: Page): Summary {
  const { blocks, ...summary } = p
  let image: string | undefined
  walkBlocks(blocks, (b) => {
    if (!image && b.type === 'image') image = b.props?.url
  })
  const dates = dateReferences(blocks)
  return {
    ...summary,
    ...(dates.length ? { dates } : {}),
    preview: blocksText(blocks).replace(/\s+/g, ' ').trim().slice(0, 250),
    image,
  }
}
export class Workspace {
  readonly sqlite: DatabaseSync
  private inTransaction = false
  readonly root: string
  readonly actor: string
  constructor(root = defaultRoot(), actor = 'Folio') {
    this.root = root
    this.actor = actor
    mkdirSync(root, { recursive: true, mode: 0o700 })
    chmodSync(root, 0o700)
    mkdirSync(join(root, 'Files'), { recursive: true, mode: 0o700 })
    this.sqlite = new DatabaseSync(join(root, 'workspace.sqlite'))
    this.sqlite
      .exec(`PRAGMA busy_timeout=15000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    INSERT OR IGNORE INTO meta VALUES('serial','0');
    CREATE TABLE IF NOT EXISTS pages (id TEXT PRIMARY KEY, parent TEXT, source TEXT, data TEXT NOT NULL, summary TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS parent_idx ON pages(parent);
    CREATE UNIQUE INDEX IF NOT EXISTS source_idx ON pages(source) WHERE source IS NOT NULL;
    CREATE TABLE IF NOT EXISTS history (page TEXT, rev INTEGER, time TEXT, actor TEXT, data TEXT NOT NULL, PRIMARY KEY(page,rev));
    CREATE TABLE IF NOT EXISTS comments(id TEXT PRIMARY KEY,page TEXT,data TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS comments_page ON comments(page);
    CREATE TABLE IF NOT EXISTS links (src TEXT, dest TEXT, PRIMARY KEY(src,dest));
    CREATE INDEX IF NOT EXISTS backlink ON links(dest);
    CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY, hash TEXT, data TEXT NOT NULL);
    CREATE VIRTUAL TABLE IF NOT EXISTS search USING fts5(id UNINDEXED,title,body,properties,tokenize='unicode61 remove_diacritics 2');
    PRAGMA user_version=1;`)
    chmodSync(join(root, 'workspace.sqlite'), 0o600)
  }
  close() {
    this.sqlite.close()
  }
  all(sql: string, ...params: SQLInputValue[]): any[] {
    return this.sqlite.prepare(sql).all(...params)
  }
  one(sql: string, ...params: SQLInputValue[]): any {
    return this.sqlite.prepare(sql).get(...params)
  }
  exec(sql: string, ...params: SQLInputValue[]) {
    return this.sqlite.prepare(sql).run(...params)
  }
  transaction<T>(fn: () => T): T {
    if (this.inTransaction) return fn()
    this.sqlite.exec('BEGIN IMMEDIATE')
    this.inTransaction = true
    try {
      const result = fn()
      this.exec("UPDATE meta SET value=CAST(value AS INTEGER)+1 WHERE key='serial'")
      this.sqlite.exec('COMMIT')
      return result
    } catch (e) {
      this.sqlite.exec('ROLLBACK')
      throw e
    } finally {
      this.inTransaction = false
    }
  }
  readSnapshot<T>(fn: () => T): T {
    if (this.inTransaction || this.sqlite.isTransaction) return fn()
    this.sqlite.exec('BEGIN DEFERRED')
    try {
      const value = fn()
      this.sqlite.exec('COMMIT')
      return value
    } catch (e) {
      this.sqlite.exec('ROLLBACK')
      throw e
    }
  }
  get serial() {
    return Number(this.one("SELECT value FROM meta WHERE key='serial'").value)
  }
  prefs(): Preferences {
    const v = this.one("SELECT value FROM meta WHERE key='prefs'")
    return { ...defaultPrefs(), readAt: '1970-01-01T00:00:00Z', ...JSON.parse(v?.value || '{}') }
  }
  settings(patch: Partial<Preferences>) {
    return this.transaction(() => {
      const v = { ...this.prefs(), ...patch }
      this.exec("INSERT OR REPLACE INTO meta VALUES('prefs',?)", stringify(v))
      return v
    })
  }
  visit(id: string, preview = false) {
    return this.transaction(() => {
      const current = this.prefs()
      const page = this.get(id)
      const recent = [page.id, ...current.recent.filter((r) => r !== page.id)].slice(0, 75)
      return this.settings({ recent, ...(preview ? {} : { last: page.id }) })
    })
  }
  updateSidebar(revision: number, tabs: PanelTab[]) {
    return this.transaction(() => {
      const state = sidebarState(this.prefs())
      if (state.revision !== revision) throw Error('Conflict. Read the sidebar again before saving.')
      const checked = validateSidebar(tabs, this.list())
      return sidebarState(this.settings({ panelTabs: checked, panelRevision: state.revision + 1 }))
    })
  }
  private actorName() {
    return this.actor === 'Folio' ? this.prefs().user : this.actor
  }
  // Imported linked views share a database. Keep its original URLs usable without duplicating rows.
  private alias(key: string) {
    const id = norm(cleanId(key))
    if (!/^[a-f0-9]{32}$/.test(id)) return undefined
    if (this.one('SELECT 1 FROM pages WHERE id=?', id)) return id
    return this.one(
      `SELECT p.id FROM pages p
      WHERE p.source LIKE 'https://app.notion.com/p/%' AND json_extract(p.summary,'$.kind')='database'
      AND (json_extract(p.summary,'$.db.collection')=? OR EXISTS(
        SELECT 1 FROM json_each(p.summary,'$.db.views') v
        WHERE json_extract(v.value,'$.id')=? OR json_extract(v.value,'$.sourcePage')=?
      )) LIMIT 1`,
      id,
      id,
      id,
    )?.id as string | undefined
  }
  get(key: string, includeTrashed = false): Page {
    const id = cleanId(key)
    const r =
      this.one('SELECT data FROM pages WHERE id=? OR source=?', id, key) ??
      this.one('SELECT data FROM pages WHERE id=?', this.alias(key) ?? '')
    if (!r) throw Error('Page not found. Use search or list_pages to find its ID.')
    const p = asJson<Page>(r)
    if (p.trashed && !includeTrashed) throw Error('Page is in the bin')
    return p
  }
  summary(key: string): Summary | undefined {
    const r = this.one('SELECT summary AS data FROM pages WHERE id=?', key)
    return r ? asJson<Summary>(r) : undefined
  }
  bySource(url: string): Page | undefined {
    const r = this.one('SELECT data FROM pages WHERE source=?', url)
    return r ? asJson<Page>(r) : undefined
  }
  list(includeTrashed = false): Summary[] {
    return this.all('SELECT summary AS data FROM pages')
      .map(asJson<Summary>)
      .filter((p) => includeTrashed || !p.trashed)
      .sort((a, b) => a.order - b.order)
  }
  children(id: string | null, trash = false): Summary[] {
    return this.all('SELECT summary AS data FROM pages WHERE parent IS ?', id)
      .map(asJson<Summary>)
      .filter((p) => trash || !p.trashed)
      .sort((a, b) => a.order - b.order)
  }
  descendants(id: string): string[] {
    return this.all(
      `WITH RECURSIVE tree(id) AS (SELECT id FROM pages WHERE parent=? UNION SELECT pages.id FROM pages JOIN tree ON pages.parent=tree.id) SELECT id FROM tree`,
      id,
    ).map((r) => r.id)
  }
  backlinks(id: string) {
    return this.all('SELECT p.summary AS data FROM links JOIN pages p ON p.id=src WHERE dest=?', id)
      .map(asJson<Summary>)
      .filter((p) => !p.trashed)
  }
  restoreObject(p: Page) {
    if (p.parent && !this.summary(p.parent)) throw Error('Backup references a missing parent')
    return this.write(p)
  }
  /** Import scripts only. A local or Codex edit is never a migration target. */
  refreshImportedPage(p: Page, revision: number) {
    return this.transaction(() => {
      const old = this.get(p.id)
      if (
        !p.source?.startsWith('https://app.notion.com/p/') ||
        old.source !== p.source ||
        p.parent !== old.parent ||
        p.kind !== old.kind ||
        old.rev !== revision ||
        old.locked ||
        old.updatedBy !== 'Notion'
      )
        throw Error('Import conflict. Original record kept.')
      return this.write(
        {
          ...p,
          updatedBy: 'Notion',
          createdBy: old.createdBy,
          // For imports without a creation date the initial connector supplied an
          // "as of" fallback. Never place it after a more precise source edit time.
          created: Date.parse(old.created) > Date.parse(p.updated) ? p.updated : old.created,
        },
        old,
        true,
      )
    })
  }
  private write(p: Page, old?: Page, preserveSourceDate = false): Page {
    if (!p.id || !/^[a-zA-Z0-9_-]{1,120}$/.test(p.id)) throw Error('Invalid page ID')
    if (typeof p.title !== 'string' || p.title.length > 20000) throw Error('Invalid title')
    if (p.folder && p.kind !== 'page') throw Error('Folders must be ordinary pages')
    if (p.kind === 'database') validateDatabase(p.db!)
    if (p.coverFocus !== undefined) p.coverFocus = checkFocus(p.coverFocus)
    validatedBlocks(p.blocks)
    if (old) {
      this.exec(
        'INSERT INTO history VALUES(?,?,?,?,?)',
        old.id,
        old.rev,
        old.updated,
        old.updatedBy,
        stringify(old),
      )
      p.rev = old.rev + 1
      if (!preserveSourceDate) {
        p.updated = now()
        p.updatedBy = this.actorName()
      }
    }
    if (old) flagEditedReview(p, old)
    const data = stringify(p)
    if (old) {
      this.exec(
        'UPDATE pages SET parent=?,source=?,data=?,summary=? WHERE id=?',
        p.parent,
        p.source || null,
        data,
        stringify(compact(p)),
        p.id,
      )
      this.exec('DELETE FROM search WHERE id=?', p.id)
      this.exec('DELETE FROM links WHERE src=?', p.id)
    } else
      this.exec(
        'INSERT INTO pages VALUES(?,?,?,?,?)',
        p.id,
        p.parent,
        p.source || null,
        data,
        stringify(compact(p)),
      )
    this.exec(
      'INSERT INTO search VALUES(?,?,?,?)',
      p.id,
      p.title,
      blocksText(p.blocks),
      Object.values(p.props).map(stringValue).join('\n'),
    )
    const linked = new Set([
      ...(p.links ?? []).map((l) => l.id),
      ...Array.from(data.matchAll(/folio:\/\/page\/([A-Za-z0-9_-]+)/g), (m) => m[1]),
    ])
    walkBlocks(p.blocks, (b) => {
      if (b.props?.page) linked.add(b.props.page)
    })
    if (p.parent && p.kind === 'row')
      for (const f of this.summary(p.parent)?.db?.fields ?? []) {
        const v = p.props[f.name]
        if (f.type === 'relation' && Array.isArray(v)) for (const id of v) linked.add(id)
      }
    for (const id of linked)
      if (id && id !== p.id) this.exec('INSERT OR IGNORE INTO links VALUES(?,?)', p.id, id)
    return p
  }
  private ruleContent(p: Page, rules: import('./types').Rule[]) {
    for (const rule of rules) {
      if (rule.pin) p.favourite = true
      if (rule.alertMinutes !== undefined) {
        if (!Number.isInteger(rule.alertMinutes) || rule.alertMinutes < 1 || rule.alertMinutes > 525600)
          throw Error('Choose a reminder delay of 1 to 525600 minutes.')
        p.reminder = new Date(Date.now() + rule.alertMinutes * 60000).toISOString()
      }
      if (rule.append?.trim()) {
        const body = rule.append.replace(/\{\{([^{}]{1,100})\}\}/g, (_, name: string) =>
          name === 'title' ? p.title : name === 'today' ? today() : stringValue(p.props[name]),
        )
        p.blocks = [...p.blocks, ...parseMarkdown(body)]
      }
    }
    return p
  }
  private rowValues(db: Database, changes: Values, old?: Values, effects: import('./types').Rule[] = []) {
    const props = { ...old, ...typed(changes, db, !!old) }
    const changed = Object.keys(changes).filter((k) => JSON.stringify(old?.[k]) !== JSON.stringify(props[k]))
    const passes = (f: import('./types').FilterNode): boolean =>
      'filters' in f
        ? !f.filters.length || (f.match === 'and' ? f.filters.every(passes) : f.filters.some(passes))
        : db.fields.some((x) => x.name === f.field) && matches(props[f.field] ?? null, f)
    for (const rule of db.rules || []) {
      if ((old && !changed.length) || (rule.where && !passes(rule.where))) continue
      if (!rule.enabled || rule.trigger !== (old ? 'change' : 'create')) continue
      if (
        rule.field &&
        (!changed.includes(rule.field) ||
          (rule.value != null && stringValue(rule.value) !== stringValue(props[rule.field])))
      )
        continue
      const values = { ...rule.set }
      for (const k of rule.expressions || []) {
        if (!Object.hasOwn(values, k)) continue
        values[k] = formula(stringValue(values[k]), (key) => {
          if (!db.fields.some((f) => f.name === key)) throw Error('Unknown property ' + key)
          return props[key] ?? null
        })
      }
      Object.assign(props, typed(values, db, true))
      effects.push(rule)
    }
    return props
  }
  /** Write the inverse edges in the same transaction as the edited row. No nested
   * rule evaluation. A locked, missing or concurrently changed target aborts the edit. */
  private writeRow(p: Page, old?: Page) {
    if (!p.parent || p.kind !== 'row') return this.write(p, old)
    const config = this.summary(p.parent)?.db
    if (!config) throw Error('Missing parent database')
    const changes = new Map<string, { prior: Page; after: Page }>()
    for (const field of config.fields) {
      if (field.type !== 'relation') continue
      const incoming = p.props[field.name],
        before = old?.props[field.name]
      if (old?.template === p.template && stringify(incoming) === stringify(before)) continue
      const ids = linkValues(incoming).map((key) => this.get(key, true).id)
      if (incoming != null) p.props[field.name] = [...new Set(ids)]
      const prior = new Set(old?.template ? [] : linkValues(before))
      const next = new Set(p.template ? [] : ids)
      for (const id of new Set([...prior, ...next])) {
        const adding = next.has(id)
        if (adding === prior.has(id)) continue
        const target = changes.get(id)?.prior ?? this.get(id, true)
        if (adding && (target.trashed || (field.relation && field.relation !== target.parent)))
          throw Error('Choose an active row in the linked database.')
        if (!field.paired) continue
        if (id === p.id) throw Error('Choose a different row for a two-way relation.')
        const inverse =
          target.parent && this.summary(target.parent)?.db?.fields.find((f) => f.name === field.paired)
        if (
          !inverse ||
          inverse.type !== 'relation' ||
          inverse.paired !== field.name ||
          inverse.relation !== p.parent
        )
          throw Error('This two-way relation has changed. Check the linked properties.')
        if (adding && target.template) throw Error('Choose a row, not a template.')
        const after = changes.get(id)?.after ?? { ...target, props: { ...target.props } }
        const links = new Set(linkValues(after.props[inverse.name]))
        if (links.has(p.id) === adding) continue
        if (target.locked) throw Error('Unlock the related row before changing a two-way relation.')
        if (adding) links.add(p.id)
        else links.delete(p.id)
        after.props[inverse.name] = [...links]
        changes.set(id, { prior: target, after })
      }
    }
    if (config.task || config.taskLinks)
      validateProjectEdits(p.parent, config, [{ after: p, prior: old }, ...changes.values()], () =>
        this.children(p.parent, true),
      )
    const saved = this.write(p, old)
    for (const entry of changes.values()) this.write(entry.after, entry.prior)
    return saved
  }
  configureProject(key: string, options: ProjectOptions, expected: number) {
    return this.transaction(() => {
      const project = this.get(key)
      const db = project.db
      if (!db || project.locked) throw Error('Choose an unlocked task database.')
      if (expected !== project.rev) throw Error('Conflict. Refresh the database before changing task links.')
      const before = structuredClone(project)
      const names = new Set([db.title, ...db.fields.map((f) => f.name)].map((n) => n.toLowerCase()))
      const roles = projectFields(project)
      const choose = (
        role: 'parent' | 'dependency',
        create: boolean,
        fieldName: string,
        opposite: string,
      ) => {
        const selected = options[role]
        if (create) {
          if (selected || names.has(fieldName.toLowerCase()) || names.has(opposite.toLowerCase()))
            throw Error('Check the existing relation names before adding another pair.')
          db.fields.push(
            { name: fieldName, type: 'relation', relation: project.id, paired: opposite },
            { name: opposite, type: 'relation', relation: project.id, paired: fieldName },
          )
          for (const view of db.views) if (view.visible) view.visible.push(fieldName, opposite)
          return fieldName
        }
        if (selected === undefined) return db.taskLinks?.[role]
        if (selected !== null && !roles.candidates.some((f) => f.name === selected))
          throw Error('Choose a relation to this database.')
        return selected
      }
      db.taskLinks = {
        parent: choose('parent', !!options.add_parent, 'Parent task', 'Subtasks'),
        dependency: choose('dependency', !!options.add_dependency, 'Depends on', 'Unblocks'),
      }
      const { parent, dependency } = projectFields(project)
      if (parent && dependency && (parent === dependency || parent.paired === dependency.name))
        throw Error('Choose different relations for sub-items and dependencies.')
      if (options.hierarchy) {
        const view = db.views.find((v) => v.id === options.view_id)
        if (
          !view ||
          !['table', 'list'].includes(view.type) ||
          !['flat', 'nested', 'parents'].includes(options.hierarchy)
        )
          throw Error('Choose a table or list view and its layout.')
        if (!parent && options.hierarchy !== 'flat')
          throw Error('Choose a parent relation to display sub-items.')
        view.hierarchy = options.hierarchy
      }
      if (!parent) for (const view of db.views) delete view.hierarchy
      const rows = this.children(project.id, true).filter((r) => !r.template)
      const initials = projectFields(before)
      for (const [role, field] of [
        ['parent', parent],
        ['dependency', dependency],
      ] as const) {
        if (field && field.name !== initials[role]?.name)
          validateProjectEdits(
            project.id,
            { ...db, taskLinks: { parent: null, dependency: null, [role]: field.name } },
            rows.map((after) => ({ after })),
            () => rows,
          )
      }
      return this.write(project, before)
    })
  }
  setRelationPair(
    key: string,
    name: string,
    paired: string | null,
    revision: number,
    targetRevision: number,
  ) {
    return this.transaction(() => {
      const a = this.get(key)
      const left = a.db?.fields.find((f) => f.name === name)
      if (!left?.relation || left.type !== 'relation')
        throw Error('Choose a relation with a target database.')
      const b = a.id === left.relation ? a : this.get(left.relation)
      if (a.rev !== revision || b.rev !== targetRevision)
        throw Error('Conflict. Refresh both databases before pairing.')
      if (!b.db || !a.db || a.locked || b.locked) throw Error('Choose two unlocked databases.')
      const inverseName = paired?.trim() ?? left.paired
      if (!inverseName || (a === b && inverseName === name))
        throw Error('Choose a separate property for the other direction.')
      if (paired !== null && left.paired && left.paired !== inverseName)
        throw Error('Disconnect the current two-way relation first.')
      const previousA = structuredClone(a),
        previousB = structuredClone(b)
      let right = b.db.fields.find((f) => f.name === inverseName)
      if (!right && paired !== null) {
        right = { name: inverseName, type: 'relation', relation: a.id }
        b.db.fields.push(right)
        for (const v of b.db.views)
          if (v.visible && !v.visible.includes(inverseName)) v.visible.push(inverseName)
      }
      if (
        !right ||
        right.type !== 'relation' ||
        right.relation !== a.id ||
        (right.paired && right.paired !== left.name)
      )
        throw Error('Choose an unused name or an available relation back to this database.')
      if (paired === null) {
        if (!left.paired || right.paired !== left.name) throw Error('No active two-way relation')
        delete left.paired
        delete right.paired
      } else {
        left.paired = right.name
        right.paired = left.name
      }
      const saved = this.write(a, previousA)
      const target = a === b ? saved : this.write(b, previousB)
      // Preserve existing links on both sides. Populate any missing reverse links as a union.
      let changed = 0
      if (paired !== null) {
        const additions = new Map<string, Map<string, Set<string>>>()
        const backfill = (source: Page, property: string, destination: Page, inverse: string) => {
          for (const row of this.children(source.id, true)) {
            if (row.template) continue
            for (const id of linkValues(row.props[property])) {
              const related = this.summary(id)
              if (!related || related.parent !== destination.id || related.template || id === row.id)
                throw Error('Resolve invalid links before enabling a two-way relation.')
              if (linkValues(related.props[inverse]).includes(row.id)) continue
              if (!additions.has(id)) additions.set(id, new Map())
              const patch = additions.get(id)!
              if (!patch.has(inverse)) patch.set(inverse, new Set(linkValues(related.props[inverse])))
              patch.get(inverse)!.add(row.id)
            }
          }
        }
        backfill(a, left.name, b, right.name)
        backfill(b, right.name, a, left.name)
        for (const [id, patch] of additions) {
          const old = this.get(id, true)
          if (old.locked) throw Error('A related row is locked. No changes were made.')
          const props = { ...old.props }
          for (const [field, ids] of patch) props[field] = [...ids]
          this.write({ ...old, props }, old)
          changed++
        }
      }
      return {
        id: saved.id,
        rev: saved.rev,
        target_id: target.id,
        target_revision: target.rev,
        paired: left.paired ?? null,
        rows_changed: changed,
      }
    })
  }
  create(input: PageInput = {}, importing = false, syncRelations = !importing): Page {
    return this.transaction(() => {
      const parent = input.parent ? this.get(input.parent) : null
      const kind = input.kind ?? (parent?.db ? 'row' : 'page')
      if ((kind === 'row') !== !!parent?.db)
        throw Error('A row must be inside a database. Only rows go directly in a database.')
      if (parent?.locked && !importing) throw Error('Unlock the parent first')
      const effects: import('./types').Rule[] = []
      const props =
        parent?.db && !importing
          ? input.template
            ? typed(input.props ?? {}, parent.db, true)
            : this.rowValues(parent.db, input.props ?? {}, undefined, effects)
          : input.props || {}
      const stamp = now(),
        author = this.actorName()
      const order =
        input.order ??
        Number(
          this.one(
            "SELECT COALESCE(MAX(json_extract(summary,'$.order')),0)+1024 AS n FROM pages WHERE parent IS ?",
            parent?.id ?? null,
          ).n,
        )
      const p: Page = {
        id: input.id ?? uid(),
        kind,
        parent: parent?.id ?? null,
        title: text(input.title),
        icon: text(input.icon),
        cover: text(input.cover),
        coverFocus: input.coverFocus,
        props,
        order,
        blocks: input.blocks ?? parseMarkdown(input.markdown),
        created: input.created || stamp,
        updated: input.updated || stamp,
        createdBy: input.createdBy || author,
        updatedBy: input.updatedBy || author,
        db: kind === 'database' ? (input.db ?? newDatabase()) : undefined,
        rev: 1,
        trashed: null,
        locked: input.locked ?? false,
        favourite: input.favourite ?? false,
        wide: input.wide ?? kind === 'database',
        small: input.small ?? false,
        font: input.font || 'default',
        source: input.source,
        titleLinks: input.titleLinks,
        template: input.template,
        folder: input.folder || undefined,
        meeting: input.meeting,
        links: input.links,
        review: importing ? input.review : undefined,
        skill: importing ? input.skill : undefined,
        reminder: input.reminder,
      }
      this.ruleContent(p, effects)
      return syncRelations ? this.writeRow(p) : this.write(p)
    })
  }
  update(key: string, patch: Patch, revision?: number): Page {
    return this.checkedUpdate(key, patch, revision)
  }
  private checkedUpdate(key: string, patch: Patch, revision?: number, rename = false): Page {
    return this.transaction(() => {
      const old = this.get(key)
      if (revision !== undefined && revision !== old.rev)
        throw Error(
          'Conflict. This page has changed since revision ' +
            revision +
            '. Reload it or save a separate copy.',
        )
      const keys = Object.keys(patch)
      if (keys.some((k) => !allowedPatch.has(k))) throw Error('Unknown page property')
      if (old.locked && keys.some((k) => !['locked', 'favourite'].includes(k)))
        throw Error('Unlock this page before editing it')
      const p = { ...old, ...patch }
      if (p.cover !== old.cover && !patch.coverFocus) delete p.coverFocus
      if (patch.parent !== undefined && patch.parent !== old.parent) {
        if (p.parent === p.id || (p.parent && this.descendants(p.id).includes(p.parent)))
          throw Error('A page cannot be moved into itself')
        const parent = p.parent ? this.get(p.parent) : null
        if (parent?.locked || parent?.db || p.kind === 'row')
          throw Error('Move ordinary pages between unlocked page folders only')
        if (patch.order === undefined) p.order = (this.children(p.parent).at(-1)?.order ?? 0) + 1024
      }
      if (patch.props) {
        const effects: import('./types').Rule[] = []
        const db = p.parent ? this.get(p.parent).db : null
        p.props = db
          ? p.template
            ? { ...old.props, ...typed(patch.props, db, true) }
            : this.rowValues(db, patch.props, old.props, effects)
          : { ...old.props, ...patch.props }
        this.ruleContent(p, effects)
      }
      if (patch.db && p.kind !== 'database') throw Error('Only databases have a schema')
      if (old.db && p.db) assertPairingUnchanged(old.db, p.db)
      if (
        !rename &&
        old.db?.meetings &&
        (old.db.meetings.date !== p.db?.meetings?.date ||
          old.db.meetings.attendees !== p.db?.meetings?.attendees) &&
        this.children(old.id, true).some((r) => r.meeting)
      )
        throw Error(
          'This database has filed meeting notes. Rename its meeting properties to keep them linked.',
        )
      if (keys.length === 0) return old
      return this.writeRow(p, old)
    })
  }
  updateDate(key: string, edit: DateEdit, expected: number) {
    return this.transaction(() => {
      const page = this.get(key)
      if (page.rev !== expected) throw Error('Conflict. Check the latest page before changing a date.')
      const blocks = markPage(page, edit)
      if (stringify(blocks) === stringify(page.blocks)) return page
      return this.update(page.id, { blocks }, expected)
    })
  }
  configureSkill(key: string, options: SkillOptions | null, revision: number) {
    return this.transaction(() => {
      const page = this.get(key)
      if (page.rev !== revision) throw Error('Conflict. Read the latest skill page first.')
      if (page.locked) throw Error('Unlock the page before changing its skill settings.')
      const skill = options === null ? undefined : skillSettings(page, options)
      if (JSON.stringify(page.skill) === JSON.stringify(skill)) return page
      return this.write({ ...page, skill }, page)
    })
  }
  reviewPage(key: string, change: ReviewChange, revision: number) {
    return this.transaction(() => {
      const page = this.get(key)
      if (page.rev !== revision) throw Error('Conflict. Read the latest page before reviewing it.')
      if (page.locked) throw Error('Unlock this page before reviewing it.')
      const review = setReview(page, change)
      if (JSON.stringify(page.review) === JSON.stringify(review)) return page
      return this.write({ ...page, review }, page)
    })
  }
  renameField(id: string, from: string, to: string, rev?: number) {
    return this.transaction(() => {
      const owner = this.get(id)
      id = owner.id
      const db = owner.db
      if (!db) throw Error('Choose a database')
      if (to !== to.trim() || !to || ['__proto__', 'constructor', 'prototype'].includes(to))
        throw Error('Choose a valid name')
      if (from === to) return this.update(id, {}, rev)
      if (db.title === from) db.title = to
      else {
        const field = db.fields.find((f) => f.name === from)
        if (!field) throw Error('Unknown property')
        field.name = to
      }
      if (db.layout) renameLayout(db.layout, from, to)
      if (db.meetings?.date === from) db.meetings.date = to
      if (db.meetings?.attendees === from) db.meetings.attendees = to
      if (db.planning?.owner === from) db.planning.owner = to
      if (db.planning?.estimate === from) db.planning.estimate = to
      if (db.taskLinks?.parent === from) db.taskLinks.parent = to
      if (db.taskLinks?.dependency === from) db.taskLinks.dependency = to
      for (const v of db.views) {
        if (v.date === from) v.date = to
        if (v.end === from) v.end = to
        if (v.group === from) v.group = to
        if (v.subgroup === from) v.subgroup = to
        if (v.splitBy === from) v.splitBy = to
        if (v.metric === from) v.metric = to
        for (const f of [
          ...filterRules(v.filters ?? []),
          ...(v.sorts ?? []),
          ...(v.highlights ?? []).flatMap((h) => filterRules(h.filters)),
        ])
          if (f.field === from) f.field = to
        v.visible = v.visible?.map((n) => (n === from ? to : n))
        v.required = v.required?.map((n) => (n === from ? to : n))
        for (const q of v.form?.questions || []) {
          if (q.field === from) q.field = to
          if (q.when?.field === from) q.when.field = to
        }
        for (const obj of [v.widths, v.summary])
          if (obj && Object.hasOwn(obj, from)) {
            Object.assign(obj, { [to]: obj[from] })
            if (from !== to) delete obj[from]
          }
      }
      validateDatabase(db)
      const replace = (values?: Values) => {
        if (!values || !Object.hasOwn(values, from)) return
        if (Object.hasOwn(values, to)) throw Error('Existing data already uses that name.')
        values[to] = values[from]
        delete values[from]
      }
      for (const rule of db.rules || []) {
        if (rule.field === from) rule.field = to
        for (const filter of filterRules(rule.where?.filters || []))
          if (filter.field === from) filter.field = to
        for (const key of rule.expressions || [])
          if (typeof rule.set[key] === 'string') rule.set[key] = renameFormula(rule.set[key], from, to)
        if (rule.expressions) rule.expressions = rule.expressions.map((k) => (k === from ? to : k))
        if (rule.append) rule.append = rule.append.split('{{' + from + '}}').join('{{' + to + '}}')
        replace(rule.set)
      }
      for (const template of db.templates || []) replace(template.props)
      for (const f of db.fields) {
        if (f.source === from) f.source = to
        replace(f.set)
      }
      function references(config: Database, local: boolean) {
        const links = config.fields
          .filter((f) => f.type === 'relation' && f.relation === id)
          .map((f) => f.name)
        let changed = false
        for (const v of config.views)
          for (const w of v.widgets || []) {
            if (w.source ? w.source === id : local) {
              if (w.group === from) {
                w.group = to
                changed = true
              }
              if (w.splitBy === from) {
                w.splitBy = to
                changed = true
              }
              if (w.metric === from) {
                w.metric = to
                changed = true
              }
              for (const f of filterRules(w.filters || []))
                if (f.field === from) {
                  f.field = to
                  changed = true
                }
            }
          }
        for (const f of config.fields)
          if (f.type === 'button') {
            const swap = (input: string) => input.split('{{' + from + '}}').join('{{' + to + '}}')
            if (local && f.confirmation) f.confirmation = swap(f.confirmation)
            for (const step of f.steps || []) {
              if ((step.database ? step.database === id : local) && step.field === from) {
                step.field = to
                changed = true
              }
              if (local) {
                if (step.value)
                  step.value = step.expression
                    ? renameFormula(step.value, from, to, links, true)
                    : swap(step.value)
                if (step.title) step.title = swap(step.title)
                if (step.text) step.text = swap(step.text)
              }
            }
          }
        if (!local && !links.length) return changed
        for (const f of config.fields) {
          if (f.type === 'rollup' && f.source && links.includes(f.source) && f.target === from) {
            f.target = to
            changed = true
          }
          if (f.formula) {
            const next = renameFormula(f.formula, from, to, links, local)
            if (next !== f.formula) {
              f.formula = next
              changed = true
            }
          }
        }
        return changed
      }
      references(db, true)
      const result = this.checkedUpdate(id, { db }, rev, true)
      for (const other of this.list(true)) {
        if (other.id === id || !other.db || !references(other.db, false)) continue
        if (other.locked) throw Error('Unlock the related database before updating its formulas or rollups.')
        const old = this.get(other.id, true)
        this.write({ ...old, db: other.db }, old)
      }
      for (const r of this.children(id, true)) {
        if (!Object.hasOwn(r.props, from)) continue
        const old = this.get(r.id, true),
          props = { ...old.props }
        replace(props)
        this.write({ ...old, props }, old)
      }
      return result
    })
  }
  duplicate(key: string, parent?: string | null, title?: string): Page {
    return this.transaction(() => {
      const original = this.get(key)
      const target = parent === undefined ? original.parent : parent
      if (target && this.get(target).locked) throw Error('Unlock the parent first')
      return this.copyTree(original, target, title ?? original.title + ' (copy)')
    })
  }
  createFromTemplate(database: string, choice: RowChoice): Page {
    return this.transaction(() => {
      const parent = this.get(database)
      const config = parent.db
      if (!config || parent.locked) throw Error('Choose an unlocked database')
      if (choice.expected !== parent.rev)
        throw Error('This database has changed. Check its templates and try again.')
      const fallback = defaultChoice(config, choice.view)
      const key = choice.template === undefined ? fallback : choice.template
      const view = config.views.find((v) => v.id === choice.view)
      const overrides = { ...(view ? rowDefaults(config, view) : {}), ...choice.props }
      if (key === null) {
        if (choice.existing || choice.copyAsTemplate || choice.templateRevision !== undefined)
          throw Error('Choose a template first')
        return this.create({ parent: parent.id, title: choice.title, props: overrides })
      }
      const source = this.get(key)
      if (!source.template || source.parent !== parent.id || source.kind !== 'row')
        throw Error('Choose a template from this database')
      if (source.rev !== choice.templateRevision)
        throw Error('This template has changed. Review it and try again.')
      if (choice.copyAsTemplate) {
        if (choice.existing) throw Error('Choose a new template')
        return this.copyTree(source, parent.id, choice.title || source.title + ' (copy)', {
          config,
          props: source.props,
          asTemplate: true,
        })
      }
      const owner = this.prefs().user,
        day = today()
      const expanded = templateContent(source, owner, day, config)
      const seed = completeValues(config, expanded.props)
      let existing: Page | undefined
      if (choice.existing) {
        existing = this.get(choice.existing.id)
        if (
          existing.kind !== 'row' ||
          existing.parent !== parent.id ||
          existing.template ||
          existing.locked ||
          existing.rev !== choice.existing.rev ||
          !emptyRow(existing) ||
          this.children(existing.id).length
        )
          throw Error('Choose an unchanged, empty and unlocked row without subpages')
        if (choice.title !== undefined || choice.props !== undefined || choice.view)
          throw Error('Only missing content can be filled in an existing row')
        for (const [k, value] of Object.entries(existing.props))
          if (value != null && value !== '' && (!Array.isArray(value) || value.length)) delete seed[k]
      }
      const effects: import('./types').Rule[] = []
      const props = existing
        ? { ...existing.props, ...typed(seed, config, true) }
        : this.rowValues(config, { ...seed, ...overrides }, undefined, effects)
      return this.copyTree(source, parent.id, existing?.title || choice.title || expanded.title, {
        config,
        owner,
        day,
        props,
        effects,
        existing,
      })
    })
  }
  private copyTree(
    original: Page,
    target: string | null,
    title: string,
    row?: {
      config: Database
      owner?: string
      day?: string
      props: Values
      existing?: Page
      asTemplate?: boolean
      effects?: import('./types').Rule[]
    },
  ) {
    const ids = [original.id, ...this.descendants(original.id)]
    const copies = new Map(ids.map((id) => [id, uid()]))
    if (row?.existing) copies.set(original.id, row.existing.id)
    if (target && ids.includes(target)) throw Error('Choose a parent outside this page')
    const copy = (p: Page, dest: string | null): Page => {
      const sourceChildren = this.children(p.id)
      const root = p === original
      const data =
        row && !row.asTemplate ? templateContent(p, row.owner!, row.day, root ? row.config : undefined) : p
      const next = remapReferences(root && row ? { ...data, props: row.props } : data, copies)
      if (next.db) {
        delete next.db.collection
        for (const view of next.db.views) delete view.sourcePage
        for (const f of next.db.fields)
          if (f.paired && f.relation && !copies.has(p.db!.fields.find((x) => x.name === f.name)!.relation!))
            delete f.paired
      }
      if (root && row?.effects) {
        next.title = title
        this.ruleContent(next, row.effects)
      }
      const blocks = cloneBlocks(next.blocks)
      const existing = root ? row?.existing : undefined
      const made = existing
        ? this.writeRow(
            {
              ...existing,
              title,
              props: next.props,
              blocks,
              icon: existing.icon || next.icon,
              cover: existing.cover || next.cover,
              coverFocus: existing.cover ? existing.coverFocus : next.coverFocus,
            },
            existing,
          )
        : this.create(
            {
              ...next,
              id: copies.get(p.id),
              parent: dest,
              title: root ? title : next.title,
              source: undefined,
              locked: false,
              favourite: (root && row?.effects?.some((r) => r.pin)) || false,
              review: next.review?.wiki ? { wiki: true } : undefined,
              template: root ? !!row?.asTemplate : next.template,
              skill: undefined,
              blocks,
              created: now(),
              updated: now(),
              createdBy: this.actorName(),
              updatedBy: this.actorName(),
              order: undefined,
            },
            true,
            root && p.kind === 'row',
          )
      for (const child of sourceChildren) copy(this.get(child.id), made.id)
      return made
    }
    return copy(original, target)
  }
  trash(key: string, restore = false): Page {
    return this.transaction(() => {
      const root = this.get(key, true)
      if (!!root.trashed !== restore) return root
      if (!restore && root.locked) throw Error('Unlock this page before moving it to the bin')
      if (restore && root.parent && this.get(root.parent, true).trashed)
        throw Error('Restore the parent page first')
      const group = restore ? null : now() + '#' + root.id
      for (const id of [root.id, ...this.descendants(root.id)]) {
        const old = this.get(id, true)
        if (old.trashed === root.trashed) this.write({ ...old, trashed: group }, old)
      }
      return this.get(key, true)
    })
  }

  history(key: string) {
    const p = this.get(key, true)
    return [
      { rev: p.rev, time: p.updated, actor: p.updatedBy, title: p.title },
      ...this.all(
        "SELECT rev,time,actor,json_extract(data,'$.title') AS title FROM history WHERE page=? ORDER BY rev>0 DESC, CASE WHEN rev>0 THEN rev END DESC, time DESC, rev DESC",
        p.id,
      ),
    ]
  }
  version(key: string, rev: number) {
    const p = this.get(key, true)
    if (p.rev === rev) return p
    const r = this.one('SELECT data FROM history WHERE page=? AND rev=?', p.id, rev)
    if (!r) throw Error('Version not found')
    return asJson<Page>(r)
  }
  restoreVersion(key: string, rev: number, expected?: number) {
    if (!Number.isInteger(rev) || rev <= 0)
      throw Error('Source snapshots are read-only. Save a separate copy instead.')
    return this.transaction(() => {
      const p = this.get(key),
        old = this.version(key, rev)
      if (p.locked || (expected !== undefined && expected !== p.rev))
        throw Error('The page is locked or has changed')
      if (p.db && old.db) assertPairingUnchanged(p.db, old.db)
      return this.writeRow(
        {
          ...old,
          review: p.review,
          skill: p.skill,
          parent: p.parent,
          order: p.order,
          trashed: null,
          locked: false,
          favourite: p.favourite,
        },
        p,
      )
    })
  }
  search(
    q: string,
    limit = 30,
    scope?: string,
    kind?: string,
    offset = 0,
    opts: SearchOptions = {},
  ): SearchHit[] {
    const scopeIds = scope ? new Set([scope, ...this.descendants(scope)]) : null
    const features = opts.contains
    const included = features
      ? new Set(
          this.all(
            features === 'comment'
              ? 'SELECT DISTINCT page AS id FROM comments'
              : features === 'attachment'
                ? "SELECT id FROM pages WHERE data LIKE '%folio-asset://files/%'"
                : "SELECT id FROM pages WHERE data LIKE '%checkListItem%'",
          ).map((r) => r.id),
        )
      : null
    const allowed = (p: Summary) => {
      if (p.trashed || (scopeIds && !scopeIds.has(p.id)) || (included && !included.has(p.id))) return false
      if (kind && p.kind !== kind && !(kind === 'meeting' && p.meeting)) return false
      if (opts.favourite && !p.favourite) return false
      if (opts.verification && reviewState(p) !== opts.verification) return false
      if (opts.author && p.updatedBy !== opts.author && p.createdBy !== opts.author) return false
      if (opts.after && p.updated < opts.after) return false
      if (opts.before && p.updated >= opts.before) return false
      return true
    }
    const lookup = cleanId(q.trim())
    if (lookup !== q.trim() || /^[a-f0-9-]{32,36}$/i.test(lookup)) {
      const p = this.summary(lookup) ?? this.summary(this.alias(lookup) ?? '')
      if (p && allowed(p)) {
        return offset
          ? []
          : [
              {
                id: p.id,
                title: p.title,
                kind: p.kind,
                icon: p.icon,
                parent: p.parent,
                updated: p.updated,
                preview: p.preview,
                verification: reviewState(p),
                view: sourceView(q.trim(), p.db),
                block: blockInLink(q.trim()),
              },
            ]
      }
    }
    const terms =
      q
        .trim()
        .slice(0, 3000)
        .match(/"[^"]+"|[\p{L}\p{N}]+/gu)
        ?.slice(0, 20) ?? []
    const words = terms
      .filter((t) => /[\p{L}\p{N}]/u.test(t))
      .map((t) => (opts.titleOnly ? 'title : ' : '') + (t.startsWith('"') ? t : '"' + t + '"*'))
      .join(' AND ')
    const rows = words
      ? this.all(
          `SELECT p.summary AS data,snippet(search,2,'','', '…',28) AS snippet FROM search JOIN pages p ON p.id=search.id
      WHERE search MATCH ? ORDER BY bm25(search,0,9,1,3)`,
          words,
        )
      : this.all("SELECT summary AS data FROM pages ORDER BY json_extract(summary,'$.updated') DESC")
    const hits: SearchHit[] = []
    for (const r of rows) {
      const p = asJson<Summary>(r)
      if (!allowed(p)) continue
      if (!words && q.trim() && !(p.icon + p.title + (opts.titleOnly ? '' : p.preview)).includes(q.trim()))
        continue
      hits.push({
        id: p.id,
        title: p.title,
        kind: p.kind,
        icon: p.icon,
        parent: p.parent,
        updated: p.updated,
        verification: reviewState(p),
        preview: r.snippet || p.preview,
      })
      if ((!opts.order || opts.order === 'relevance') && hits.length >= limit + offset) break
    }
    if (opts.order === 'updated') hits.sort((a, b) => b.updated.localeCompare(a.updated))
    if (opts.order === 'title')
      hits.sort((a, b) => a.title.localeCompare(b.title, 'en-GB', { numeric: true, sensitivity: 'base' }))
    if (opts.order === 'created') {
      const times = new Map(
        rows.map((r) => {
          const p = asJson<Summary>(r)
          return [p.id, p.created]
        }),
      )
      hits.sort((a, b) => (times.get(b.id) ?? '').localeCompare(times.get(a.id) ?? ''))
    }
    return hits.slice(offset, offset + limit)
  }
  checklists(page?: string) {
    const docs = page
      ? [this.get(page)]
      : this.all(
          "SELECT data FROM pages WHERE json_extract(summary,'$.trashed') IS NULL AND data LIKE '%checkListItem%' ORDER BY json_extract(summary,'$.updated') DESC",
        ).map(asJson<Page>)
    const items: ChecklistItem[] = []
    for (const p of docs) {
      if (p.template) continue
      walkBlocks(p.blocks, (b) => {
        if (b.type === 'checkListItem' && b.id)
          items.push({
            page: p.id,
            title: p.title,
            rev: p.rev,
            locked: p.locked,
            block: b.id,
            checked: !!b.props?.checked,
            text: describeBlock(b),
          })
      })
    }
    return items
  }
  tick(page: string, block: string, checked: boolean, rev: number) {
    return this.transaction(() => {
      const p = this.get(page)
      return this.update(page, { blocks: editBlock(p.blocks, block, 'check', [], checked) }, rev)
    })
  }
  query(id: string, view?: Partial<View>, search = '', offset = 0, limit = 100) {
    const db = this.get(id)
    if (!db.db) throw Error('Choose a database to query')
    const pages = this.list(),
      get = calculator(pages)
    if (view?.type === 'combined') {
      const data = combine(db, view, pages, get, search)
      return {
        total: data.rows.length,
        more: offset + limit < data.rows.length,
        unavailable: data.unavailable,
        rows: data.rows.slice(offset, offset + limit).map((p) => ({
          id: p.id,
          title: p.title,
          url: pageUrl(p.id),
          rev: p.rev,
          database: p.parent,
          properties: Object.fromEntries(data.columns.map((f) => [f.name, data.value(p, f.name)])),
        })),
      }
    }
    const filtered = queryRows(
      pages.filter((r) => r.parent === db.id && r.kind === 'row' && !r.template),
      view ?? {},
      get,
      search,
    )
    const result = outlineRows(filtered, projectFields(db).parent, view?.hierarchy, []).rows
    return {
      total: result.length,
      more: offset + limit < result.length,
      rows: result.slice(offset, offset + limit).map((p) => ({
        id: p.id,
        title: p.title,
        url: pageUrl(p.id),
        rev: p.rev,
        properties: Object.fromEntries(db.db!.fields.map((f) => [f.name, get(p, f.name)])),
      })),
    }
  }
  comments(page?: string): Comment[] {
    const rows = page
      ? this.all('SELECT data FROM comments WHERE page=?', page)
      : this.all('SELECT data FROM comments')
    return rows.map(asJson<Comment>).sort((a, b) => a.time.localeCompare(b.time))
  }
  comment(page: string, body: string, opts: Partial<Comment> = {}): Comment {
    return this.transaction(() => {
      const document = this.get(page)
      page = document.id
      if (!body.trim()) throw Error('Write a comment first')
      let parent = opts.parent || null
      if (parent) {
        if (opts.suggestion) throw Error('Start a discussion to suggest an edit.')
        const thread = this.comments(page).find((c) => c.id === parent)
        if (!thread) throw Error('Reply target not found')
        if (thread.resolved) throw Error('Reopen the discussion before replying.')
        parent = thread.parent || thread.id
      }
      let block = opts.block || undefined
      if (block) locateBlock(document.blocks, block)
      if (opts.suggestion !== undefined && (!opts.quote?.trim() || !opts.suggestion.trim()))
        throw Error('Choose a passage and add replacement text.')
      if (opts.quote) {
        try {
          block = findPassage(document.blocks, { quote: opts.quote, block }).id
        } catch (e) {
          if (opts.suggestion) throw e
          block = undefined
        }
      }
      const item: Comment = {
        id: opts.id || uid(),
        page,
        text: body,
        parent,
        block,
        time: opts.time || now(),
        author: opts.author || this.actorName(),
        quote: opts.quote || '',
        resolved: !!opts.resolved,
        suggestion: opts.suggestion,
      }
      this.exec('INSERT INTO comments VALUES(?,?,?)', item.id, page, stringify(item))
      return item
    })
  }
  changeComment(id: string, patch: Partial<Pick<Comment, 'resolved' | 'text' | 'reactions' | 'accepted'>>) {
    return this.transaction(() => {
      const r = this.one('SELECT data FROM comments WHERE id=?', id)
      if (!r) throw Error('Comment not found')
      const item = asJson<Comment>(r)
      if (patch.text !== undefined && !patch.text.trim()) throw Error('Write a comment first.')
      if (item.parent && patch.resolved !== undefined)
        throw Error('Resolve the whole discussion from its first comment.')
      if (patch.accepted && (!item.suggestion || !item.quote || item.parent))
        throw Error('Choose a suggested edit on a discussion.')
      if (item.accepted && patch.accepted === false)
        throw Error('Use page history to recover the earlier text.')
      const changes: Partial<Comment> = {}
      if (patch.text !== undefined) changes.text = patch.text
      if (patch.resolved !== undefined) changes.resolved = !!patch.resolved
      if (patch.reactions) changes.reactions = [...new Set(patch.reactions)]
      if (patch.accepted && item.suggestion && item.quote && !item.accepted) {
        const p = this.get(item.page)
        editPassage(p.blocks, { quote: item.quote, block: item.block, replacement: item.suggestion })
        this.update(p.id, { blocks: p.blocks }, p.rev)
        changes.resolved = true
        changes.accepted = true
      }
      const changed = { ...item, ...changes, edited: now() }
      this.exec('UPDATE comments SET data=? WHERE id=?', stringify(changed), id)
      if (!item.parent && changed.resolved !== item.resolved) {
        for (const reply of this.comments(item.page)) {
          if (reply.parent === id)
            this.exec(
              'UPDATE comments SET data=? WHERE id=?',
              stringify({ ...reply, resolved: changed.resolved }),
              reply.id,
            )
        }
      }
      return changed
    })
  }
  addFile(name: string, type: string, bytes: Uint8Array, desiredId?: string): Attachment {
    if (bytes.byteLength > 512 * 1024 * 1024) throw Error('Choose a file under 512 MB')
    const hash = createHash('sha256').update(bytes).digest('hex')
    const path = join(this.root, 'Files', hash)
    if (!existsSync(path)) {
      const temp = path + '.' + uid() + '.partial'
      writeFileSync(temp, bytes, { mode: 0o600, flag: 'wx' })
      renameSync(temp, path)
    }
    return this.transaction(() => {
      const same = this.all('SELECT data FROM files WHERE hash=?', hash)
        .map(asJson<Attachment>)
        .find((f) => f.name === name && (!desiredId || f.id === desiredId))
      if (same) return same
      const file = {
        id: desiredId ?? uid(),
        name: basename(name).replace(/[\u0000-\u001f]/g, '') || 'Attachment',
        type,
        size: bytes.byteLength,
        hash,
      }
      this.exec('INSERT INTO files VALUES(?,?,?)', file.id, hash, stringify(file))
      return file
    })
  }
  file(id: string) {
    const r = this.one('SELECT data FROM files WHERE id=?', id)
    if (!r) throw Error('File not found')
    const file = asJson<Attachment>(r)
    if (!/^[a-f0-9]{64}$/.test(file.hash)) throw Error('Invalid attachment reference')
    return { file, path: join(this.root, 'Files', file.hash) }
  }
  attachments(page?: string) {
    const owners = new Map<string, string[]>()
    const pages = page
      ? [{ data: stringify(this.get(page)) }]
      : this.all(
          "SELECT data FROM pages WHERE json_extract(summary,'$.trashed') IS NULL AND data LIKE '%folio-asset://files/%'",
        )
    for (const p of pages) {
      const data = JSON.parse(p.data) as Page
      for (const { 1: id } of p.data.matchAll(/folio-asset:\/\/files\/([a-f0-9-]{32,36})\//gi)) {
        const list = owners.get(id) ?? []
        if (!list.includes(data.id)) list.push(data.id)
        owners.set(id, list)
      }
    }
    return this.all('SELECT data FROM files')
      .map(asJson<Attachment>)
      .filter((f) => owners.has(f.id))
      .map((f) => ({ ...f, url: fileUrl(f), pages: owners.get(f.id)! }))
  }
  snapshot() {
    const dir = join(this.root, 'Backups')
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const name = 'Folio ' + now().replaceAll(':', '-') + '.sqlite'
    const file = join(dir, name)
    this.exec('VACUUM INTO ?', file)
    chmodSync(file, 0o600)
    return file
  }
  backups() {
    const dir = join(this.root, 'Backups')
    if (!existsSync(dir)) return []
    return readdirSync(dir)
      .filter((n) => n.endsWith('.sqlite'))
      .sort()
      .reverse()
      .map((name) => ({ name, size: statSync(join(dir, name)).size }))
  }
  verify() {
    const files = this.all('SELECT data FROM files').map(asJson<Attachment>)
    const bad = files.filter((f) => {
      const { path } = this.file(f.id)
      return (
        !existsSync(path) ||
        statSync(path).size !== f.size ||
        createHash('sha256').update(readFileSync(path)).digest('hex') !== f.hash
      )
    })
    const pages = this.list(true),
      byId = new Map(pages.map((p) => [p.id, p]))
    return {
      integrity: this.one('PRAGMA integrity_check').integrity_check,
      pages: pages.length,
      rows: pages.filter((p) => p.kind === 'row').length,
      databases: pages.filter((p) => p.db).length,
      files: files.length,
      badFiles: bad.map((f) => f.id),
      orphanPages: pages.filter((p) => p.parent && !byId.has(p.parent)).map((p) => p.id),
      missingLinks: this.all(
        'SELECT DISTINCT dest FROM links LEFT JOIN pages ON pages.id=dest WHERE pages.id IS NULL',
      ).map((r) => r.dest),
      indexed: this.one('SELECT count(*) AS n FROM search').n,
    }
  }
}
