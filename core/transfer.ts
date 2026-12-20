import { extname, basename, posix, join } from 'node:path'
import {
  readFileSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  copyFileSync,
  chmodSync,
  writeFileSync,
  openSync,
  readSync,
  closeSync,
  rmSync,
  constants,
} from 'node:fs'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { zipSync, unzipSync, strFromU8, strToU8, type Zippable } from 'fflate'
import Papa from 'papaparse'
import TurndownService from 'turndown'
import { block, blocksText } from './blocks'
import { fileUrl, remapReferences, type Attachment, type Workspace } from './store'
import { makeView, now, pageUrl, uid, type Comment, type Field, type Page, type Values } from './types'
const safe = (s: string) => {
  const name = s
    .replace(/[\\/:*?"<>|\x00-\x1F]/g, '-')
    .trim()
    .replace(/^\.+/, '')
  let result = ''
  for (const char of name) {
    if (Buffer.byteLength(result + char) > 160) break
    result += char
  }
  return result || 'Untitled'
}
const clean = (s: string) => s.replace(/(?:[ _-])[a-f0-9]{32}(?:_all)?$/i, '').trim()
const asText = (b: Uint8Array) => strFromU8(b).replace(/^\uFEFF/, '')
export function mediaType(filename: string) {
  const table: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.avif': 'image/avif',
    '.mp4': 'video/mp4',
    '.mov': 'video/quicktime',
    '.m4a': 'audio/mp4',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.pdf': 'application/pdf',
    '.txt': 'text/plain',
    '.md': 'text/markdown',
    '.html': 'text/html',
    '.csv': 'text/csv',
  }
  Object.assign(table, {
    '.flac': 'audio/flac',
    '.ogg': 'audio/ogg',
    '.aac': 'audio/aac',
    '.aif': 'audio/aiff',
    '.aiff': 'audio/aiff',
    '.webm': 'video/webm',
    '.weba': 'audio/webm',
    '.mkv': 'video/x-matroska',
    '.m4v': 'video/mp4',
  })
  return table[extname(filename).toLowerCase()] || 'application/octet-stream'
}
export function fileBlock(f: Attachment) {
  return block(
    ['image', 'video', 'audio'].includes(f.type.split('/')[0]) ? f.type.split('/')[0] : 'file',
    undefined,
    { name: f.name, url: fileUrl(f) },
  )
}
export function csvRows(db: Workspace, id: string) {
  const p = db.get(id)
  if (!p.db) throw Error('CSV requires a database')
  const rows = db.query(id, {}, '', 0, Number.MAX_SAFE_INTEGER).rows
  return Papa.unparse(
    {
      fields: [p.db.title, ...p.db.fields.map((f) => f.name)],
      data: rows.map((r) => [r.title, ...p.db!.fields.map((f) => r.properties[f.name])]),
    },
    { escapeFormulae: true },
  )
}
export function portable(db: Workspace): Uint8Array {
  const archive: Zippable = {}
  db.readSnapshot(() => {
    const pages: Page[] = db.all('SELECT data FROM pages').map((r) => JSON.parse(r.data))
    const files: Attachment[] = db.all('SELECT data FROM files').map((r) => JSON.parse(r.data))
    const history = db.all('SELECT data FROM history').map((r) => JSON.parse(r.data))
    const paths: Record<string, string> = {}
    const limit =
      'This workspace needs a folder backup. In Settings, use Back up to folder for all files and revisions.'
    if (
      [...new Map(files.map((f) => [f.hash, f.size])).values()].reduce((n, size) => n + size, 0) >
      1000 * 1024 * 1024
    )
      throw Error(limit)
    const pagePaths = new Map(pages.map((p) => [p.id, safe(p.title) + ' ' + p.id + '.md']))
    for (const f of files) {
      const path = (paths[f.hash] ??= 'Files/' + f.hash + ' - ' + safe(f.name))
      archive[path] ??= [readFileSync(db.file(f.id).path), { level: 0 }]
    }
    const manifest = {
      format: 'Folio/1',
      date: now(),
      prefs: db.prefs(),
      pages,
      history,
      comments: db.comments(),
      files,
      paths,
    }
    archive['Folio.json'] = strToU8(JSON.stringify(manifest))
    const encode = (s: string) => encodeURIComponent(s).replaceAll('(', '%28').replaceAll(')', '%29')
    const localLinks = (s: string) =>
      s
        .replace(/folio-asset:\/\/files\/([a-f0-9-]+)\/[^\s)]+/gi, (link, id) => {
          const file = files.find((f) => f.id === id)
          return file ? '../Files/' + encode(basename(paths[file.hash])) : link
        })
        .replace(/folio:\/\/page\/([\w-]+)/g, (link, id) =>
          pagePaths.has(id) ? encode(pagePaths.get(id)!) : link,
        )
    for (const p of pages) {
      const path = 'Readable/' + safe(p.title) + ' ' + p.id
      if (p.db && !p.trashed) archive[path + '.csv'] = strToU8(csvRows(db, p.id))
      const values = Object.entries(p.props)
        .map(
          ([k, v]) =>
            '**' +
            k +
            '** ' +
            (Array.isArray(v)
              ? v
                  .map((x) =>
                    pagePaths.has(x) ? '[' + (db.summary(x)?.title || 'Page') + '](' + pageUrl(x) + ')' : x,
                  )
                  .join(', ')
              : String(v ?? '')),
        )
        .join('\n\n')
      const titleLinks = p.titleLinks?.map((o) => '[' + o.label + '](' + o.url + ')').join(' ') || ''
      const contents = [titleLinks, values, blocksText(p.blocks, true)].filter(Boolean).join('\n\n')
      archive[path + '.md'] = strToU8('# ' + p.title + '\n\n' + localLinks(contents) + '\n')
    }
    const entries = Object.values(archive)
    if (
      entries.length > 30000 ||
      entries.reduce<number>((n, e) => n + Number((Array.isArray(e) ? e[0] : e).length), 0) >
        1024 * 1024 * 1024
    )
      throw Error(limit)
  })
  return zipSync(archive, { level: 4 })
}
export function unpack(bytes: Uint8Array) {
  let total = 0,
    count = 0
  const files = unzipSync(bytes, {
    filter: (f) => {
      if (
        (f.name.includes('..') && f.name.split(/[\\/]/).includes('..')) ||
        f.name.startsWith('/') ||
        f.name.includes('\\')
      )
        throw Error('Unsafe file path in archive')
      if (f.name.endsWith('/') || f.name.startsWith('__MACOSX/') || basename(f.name).startsWith('.'))
        return false
      total += f.originalSize
      if (total > 1024 * 1024 * 1024 || ++count > 30000) throw Error('Archive is too large to open in memory')
      return true
    },
  })
  return files
}
export function restorePortable(
  db: Workspace,
  files: Record<string, Uint8Array>,
  load?: (f: Attachment) => Uint8Array,
) {
  const m = JSON.parse(asText(files['Folio.json'])) as {
    format: string
    pages: Page[]
    files: Attachment[]
    history: Page[]
    comments: Comment[]
    paths?: Record<string, string>
    prefs: ReturnType<Workspace['prefs']>
  }
  if (m.format !== 'Folio/1' || !m.pages?.length) throw Error('Not a Folio backup or no pages in backup')
  const empty = !db.one('SELECT id FROM pages LIMIT 1')
  return db.transaction(() => {
    const root = empty ? null : db.create({ title: 'Restored workspace · ' + now().slice(0, 10), icon: '🗃️' })
    const remap = new Map<string, string>()
    for (const p of [...m.pages, ...m.files, ...m.comments]) {
      if (!/^[a-zA-Z0-9_-]{1,120}$/.test(p.id)) throw Error('Invalid object ID in backup')
      if (!empty) remap.set(p.id, uid())
    }
    function mapped<T>(object: T): T {
      if (empty) return object
      return remapReferences(object, remap)
    }
    for (const f of m.files) {
      const bytes = load ? load(f) : files[m.paths?.[f.hash] ?? 'Files/' + f.hash]
      if (!bytes || !/^[0-9a-f]{64}$/.test(f.hash)) throw Error('Attachment missing from backup')
      if (bytes.length !== f.size || createHash('sha256').update(bytes).digest('hex') !== f.hash)
        throw Error('Attachment hash mismatch')
      const added = db.addFile(f.name, f.type, bytes, remap.get(f.id) || f.id)
      if (added.hash !== f.hash) throw Error('Attachment hash mismatch')
    }
    const pending = new Map(m.pages.map((p) => [p.id, p]))
    const adding = new Set<string>()
    function add(p: Page) {
      if (adding.has(p.id)) throw Error('Circular page structure in backup')
      adding.add(p.id)
      if (p.parent && pending.has(p.parent)) add(pending.get(p.parent)!)
      const q = mapped(p)
      db.restoreObject({
        ...q,
        parent: q.parent || root?.id || null,
        source: empty ? q.source : q.source?.startsWith('folio:chat:') ? 'folio:chat:' + q.id : undefined,
      })
      pending.delete(p.id)
      adding.delete(p.id)
    }
    for (const p of pending.values()) add(p)
    for (const p of m.history || []) {
      const q = mapped(p)
      db.exec(
        'INSERT INTO history VALUES(?,?,?,?,?)',
        q.id,
        q.rev,
        q.updated,
        q.updatedBy,
        JSON.stringify({
          ...q,
          parent: q.parent || root?.id || null,
          source: empty ? q.source : q.source?.startsWith('folio:chat:') ? 'folio:chat:' + q.id : undefined,
        }),
      )
    }
    for (const c of m.comments) {
      const q = mapped(c)
      db.exec('INSERT INTO comments VALUES(?,?,?)', q.id, q.page, JSON.stringify(q))
    }
    if (empty) db.settings(m.prefs)
    return {
      id: root?.id ?? m.pages.find((p) => !p.parent && !p.trashed)?.id,
      count: m.pages.length,
      files: m.files.length,
    }
  })
}
/** Restore a SQLite snapshot or independent backup folder. File reads are lazy, keeping only
 * one attachment in memory at a time even for workspaces larger than the ZIP import limit. */
function restoreSqlite(db: Workspace, file: string, folder: string) {
  if (!lstatSync(file).isFile() || !lstatSync(folder).isDirectory())
    throw Error('Choose a regular local backup.')
  const source = new DatabaseSync(file, { readOnly: true })
  try {
    source.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON')
    if (
      source.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok' ||
      source.prepare('PRAGMA user_version').get()?.user_version !== 1
    )
      throw Error('Invalid snapshot')
    const get = (table: string) =>
      source
        .prepare('SELECT data FROM ' + table)
        .all()
        .map((row) => JSON.parse(String(row.data)))
    const prefs = source.prepare("SELECT value FROM meta WHERE key='prefs'").get()?.value
    const manifest = {
      format: 'Folio/1',
      pages: get('pages'),
      files: get('files'),
      history: get('history'),
      comments: get('comments'),
      prefs: prefs ? JSON.parse(String(prefs)) : db.prefs(),
    }
    const input: Record<string, Uint8Array> = { 'Folio.json': strToU8(JSON.stringify(manifest)) }
    return restorePortable(db, input, (f) => {
      if (!/^[a-f0-9]{64}$/.test(f.hash)) throw Error('Invalid file reference')
      const path = join(folder, f.hash)
      const info = lstatSync(path, { throwIfNoEntry: false })
      if (!info?.isFile() || info.size !== f.size || info.size > 512 * 1024 * 1024)
        throw Error('An attachment is missing or incomplete. Try another backup.')
      return readFileSync(path)
    })
  } finally {
    source.close()
  }
}
export function restoreSnapshot(db: Workspace, name: string) {
  if (!/^Folio [\dTZ.\-]+\.sqlite$/.test(name) || !db.backups().some((f) => f.name === name))
    throw Error('Choose a Folio snapshot')
  return restoreSqlite(db, join(db.root, 'Backups', name), join(db.root, 'Files'))
}
function hashFile(path: string) {
  const hash = createHash('sha256')
  const fd = openSync(path, 'r')
  try {
    const chunk = Buffer.allocUnsafe(1024 * 1024)
    while (true) {
      const count = readSync(fd, chunk, 0, chunk.length, null)
      if (!count) break
      hash.update(chunk.subarray(0, count))
    }
    return hash.digest('hex')
  } finally {
    closeSync(fd)
  }
}
export function backupFolder(db: Workspace, destination = join(db.root, 'Backups')) {
  mkdirSync(destination, { recursive: true, mode: 0o700 })
  if (!lstatSync(destination).isDirectory()) throw Error('Choose a folder.')
  const folder = mkdtempSync(join(destination, 'Folio ' + now().replaceAll(':', '-') + ' '))
  const data = join(folder, 'Folio.sqlite'),
    files = join(folder, 'Files')
  try {
    mkdirSync(files, { mode: 0o700 })
    db.exec('VACUUM INTO ?', data)
    chmodSync(data, 0o600)
    const saved = new DatabaseSync(data, { readOnly: true })
    const unique = new Set<string>()
    let total = 0,
      pages = 0
    try {
      if (saved.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok')
        throw Error('Snapshot integrity check failed')
      pages = Number(saved.prepare('SELECT COUNT(*) AS n FROM pages').get()!.n)
      for (const row of saved.prepare('SELECT data FROM files').iterate()) {
        const asset = JSON.parse(String(row.data)) as Attachment
        if (!/^[a-f0-9]{64}$/.test(asset.hash)) throw Error('Invalid file reference')
        if (unique.has(asset.hash)) continue
        const output = join(files, asset.hash)
        const source = join(db.root, 'Files', asset.hash)
        if (!lstatSync(source).isFile()) throw Error('A workspace attachment is missing.')
        copyFileSync(source, output, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE)
        chmodSync(output, 0o600)
        if (lstatSync(output).size !== asset.size || hashFile(output) !== asset.hash)
          throw Error('Attachment check failed')
        total += asset.size
        unique.add(asset.hash)
      }
    } finally {
      saved.close()
    }
    const result = {
      format: 'Folio-folder/1',
      date: now(),
      pages,
      files: unique.size,
      bytes: total,
      digest: hashFile(data),
    }
    writeFileSync(join(folder, 'Backup.json'), JSON.stringify(result, null, 2), { mode: 0o600, flag: 'wx' })
    return { path: folder, ...result }
  } catch (e) {
    // Never remove anything from the destination outside our unique, unfinished folder.
    rmSync(folder, { force: true, recursive: true })
    throw e
  }
}
export function restoreFolder(db: Workspace, folder: string) {
  const data = join(folder, 'Folio.sqlite'),
    manifest = join(folder, 'Backup.json')
  if (
    !lstatSync(folder).isDirectory() ||
    !lstatSync(manifest).isFile() ||
    !lstatSync(data).isFile() ||
    lstatSync(manifest).size > 16384
  )
    throw Error('Choose a complete Folio backup folder.')
  const info = JSON.parse(readFileSync(manifest, 'utf8'))
  if (info.format !== 'Folio-folder/1' || info.digest !== hashFile(data))
    throw Error('This backup is incomplete or has been changed.')
  return restoreSqlite(db, data, join(folder, 'Files'))
}
export function parseCsv(text: string) {
  const result = Papa.parse<string[]>(text, { skipEmptyLines: 'greedy' })
  if (result.errors.some((e) => e.code === 'MissingQuotes')) throw Error('Unclosed CSV field')
  if (!result.data.length) throw Error('Empty CSV file')
  const [header, ...rows] = result.data,
    names = new Set<string>()
  const unique = header.map((n, i) => {
    let name = n.trim() || 'Column ' + (i + 1)
    while (names.has(name.toLowerCase())) name += ' 2'
    names.add(name.toLowerCase())
    return name
  })
  const fields: Field[] = unique.slice(1).map((name, i) => {
    const values = [...new Set(rows.map((r) => r[i + 1]).filter(Boolean))]
    if (!values.length) return { name, type: 'text' }
    if (/^(status|stage|state)$/i.test(name)) return { name, type: 'status', options: values }
    if (/^(priority|type|category)$/i.test(name)) return { name, type: 'select', options: values }
    if (values.every((v) => /^\d{4}-\d\d-\d\d(?:T[^/]+)?(?:\/\d{4}-\d\d-\d\d(?:T.+)?)?$/.test(v)))
      return { name, type: 'date' }
    if (values.every((v) => /^(true|false|yes|no)$/i.test(v))) return { name, type: 'checkbox' }
    if (values.every((v) => /^-?(0|[1-9]\d*)(\.\d+)?$/.test(v) && Number.isSafeInteger(Math.trunc(+v))))
      return { name, type: 'number' }
    if (values.every((v) => /^https?:\/\//.test(v))) return { name, type: 'url' }
    return { name, type: 'text' }
  })
  return { title: unique[0], fields, rows }
}
export function importFiles(db: Workspace, input: Record<string, Uint8Array>, parent: string | null = null) {
  const docs: Record<string, Uint8Array> = {}
  const expand = (files: Record<string, Uint8Array>, depth = 0) => {
    for (const [k, bytes] of Object.entries(files)) {
      if (!files['Folio.json'] && k.endsWith('.zip') && depth < 2) {
        const entries = unpack(bytes)
        if (
          entries['Folio.json'] ||
          Object.keys(entries).some((path) => /\.(md|markdown|csv|html?)$/i.test(path)) ||
          depth === 0
        )
          expand(entries, depth + 1)
        else docs[k] = bytes
      } else docs[k] = bytes
    }
  }
  expand(input)
  if (docs['Folio.json']) return restorePortable(db, docs)
  return db.transaction(() => {
    const paths = Object.keys(docs)
      .filter((k) => !k.endsWith('/') && !basename(k).startsWith('.'))
      .sort((a, b) => a.split('/').length - b.split('/').length)
    const isDoc = (k: string) => /\.(md|markdown|txt|html?|csv)$/i.test(k)
    const aliases = new Map<string, string>()
    for (const k of paths.filter((k) => /_all\.csv$/i.test(k))) {
      const original = k.replace(/_all\.csv$/i, '.csv')
      if (!docs[original]) continue
      const view = parseCsv(asText(docs[original])),
        full = parseCsv(asText(docs[k]))
      const present = new Set(full.rows.map((r) => r[0]))
      if (full.rows.length >= view.rows.length && view.rows.every((r) => present.has(r[0]))) {
        docs[original] = docs[k]
        aliases.set(k, original)
      }
    }
    const files = paths.filter((k) => isDoc(k) && !aliases.has(k))
    const ids = new Map(files.map((k) => [k, uid()]))
    for (const [alias, k] of aliases) ids.set(alias, ids.get(k)!)
    const parents = new Map(files.map((k) => [k.slice(0, -extname(k).length), ids.get(k)!]))
    const theRoot =
      files.length > 1 ? db.create({ parent, title: 'Imported · ' + now().slice(0, 10), icon: '📥' }) : null
    const dest = theRoot?.id || parent
    const attachments = new Map<string, Attachment>()
    const linked = new Set<string>()
    for (const name of paths.filter((k) => !isDoc(k))) {
      const file = db.addFile(basename(name), mediaType(name), docs[name])
      attachments.set(name, file)
    }
    const rewrite = (s: string, k: string) =>
      s.replace(/\]\(([^)\n]+)\)/g, (full, ref) => {
        let name
        try {
          name = posix.normalize(posix.join(posix.dirname(k), decodeURIComponent(ref.split('#')[0])))
        } catch {
          return full
        }
        if (ids.has(name)) return '](' + pageUrl(ids.get(name)!) + ')'
        const file = attachments.get(name)
        if (file) {
          linked.add(name)
          return '](' + fileUrl(file) + ')'
        }
        return full
      })
    let first = theRoot?.id,
      count = 0
    const csvChildren = new Map<string, { data: ReturnType<typeof parseCsv>; used: Set<number> }>()
    for (const k of files) {
      const suffix = extname(k),
        id = ids.get(k)!,
        parentId = parents.get(posix.dirname(k)) || dest
      const name = clean(basename(k, suffix))
      first ??= id
      let content = asText(docs[k])
      if (suffix.toLowerCase() === '.csv') {
        const data = parseCsv(content)
        db.create({
          id,
          parent: parentId,
          kind: 'database',
          title: name,
          db: { title: data.title, fields: data.fields, views: [makeView('table', data.fields)] },
        })
        csvChildren.set(id, { data, used: new Set() })
      } else {
        if (/^\.html?$/i.test(suffix))
          content = new TurndownService({ headingStyle: 'atx' }).turndown(content)
        const match = content.match(/^# ([^\n]+)\r?\n/)
        const title = match ? match[1].trim() : name
        if (match) content = content.slice(match[0].length)
        let props: Values = {}
        const csv = parentId ? csvChildren.get(parentId) : null
        if (csv) {
          const index = csv.data.rows.findIndex((r, i) => !csv.used.has(i) && [title, name].includes(r[0]))
          if (index !== -1) {
            csv.used.add(index)
            props = Object.fromEntries(
              csv.data.fields.map((f, j) => [f.name, csv.data.rows[index][j + 1] ?? '']),
            )
          }
        }
        db.create({ id, parent: parentId, title, props, markdown: rewrite(content, k) })
      }
      count++
    }
    for (const [id, { data, used }] of csvChildren) {
      for (const [i, row] of data.rows.entries())
        if (!used.has(i)) {
          db.create({
            parent: id,
            title: row[0],
            props: Object.fromEntries(data.fields.map((f, j) => [f.name, row[j + 1] ?? ''])),
          })
          count++
        }
    }
    const extra = [...attachments].filter(([n]) => !linked.has(n)).map(([, f]) => fileBlock(f))
    if (extra.length) {
      const p = db.create({ parent: dest, title: 'Imported files', icon: '📎', blocks: extra })
      first ??= p.id
      count++
    }
    if (!first) throw Error('No importable files found')
    return { id: first, count, files: attachments.size }
  })
}
