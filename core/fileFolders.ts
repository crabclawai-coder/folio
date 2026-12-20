import { fileUrl, type Workspace } from './store'
import { fileBlock } from './transfer'
import { isLocalFile, pageUrl, type Page } from './types'
import { folderItems, managedFile } from './folderBlocks'
export { folderItems } from './folderBlocks'

type Change =
  | { command: 'rename'; title: string }
  | { command: 'add_subfolder'; title: string }
  | { command: 'add_files'; files: string[] }
  | { command: 'remove_files'; files: string[] }
  | { command: 'move_files'; files: string[]; to: string; destination_revision: number }
  | { command: 'move'; parent_id: string | null }

function folderName(title: string) {
  if (!title?.trim()) throw Error('Name the folder')
  return title.trim()
}
export function folderPage(db: Workspace, id: string, expected?: number) {
  const p = db.get(id)
  if (!p.folder || p.kind !== 'page') throw Error('Choose a file folder')
  if (expected !== undefined) {
    if (p.locked) throw Error('Unlock this folder before making changes')
    if (p.rev !== expected) throw Error('Conflict. Read the folder again to see recent changes.')
  }
  return p
}
function parentPage(db: Workspace, id?: string | null, expected?: number) {
  if (!id) return null
  const p = db.get(id)
  if (p.locked || p.db || p.template) throw Error('Choose an unlocked page, project row or folder')
  if (expected !== undefined && p.rev !== expected) throw Error('Conflict. Check the parent page again.')
  return p.id
}
export function createFolder(db: Workspace, title: string, parent?: string | null, expected?: number) {
  return db.transaction(() =>
    db.create({
      parent: parentPage(db, parent, expected),
      kind: 'page',
      title: folderName(title),
      icon: '📁',
      folder: true,
    }),
  )
}
function updateFiles(db: Workspace, p: Page, links: string[], add: boolean) {
  if (!Array.isArray(links) || !links.length || links.length > 500)
    throw Error('Select between one and 500 files')
  const existing = new Set(folderItems(p))
  const requested = new Map(
    links.map((link) => {
      if (typeof link !== 'string' || (!isLocalFile(link) && !add))
        throw Error('Use exact local file URLs when removing or moving files')
      const key = isLocalFile(link) ? new URL(link).pathname.split('/')[1] : link
      const { file } = db.file(key)
      const url = fileUrl(file)
      if (link !== url && link !== key) throw Error('The file link does not match its local name.')
      if (!add && !existing.has(url)) throw Error('A selected file is missing from this folder')
      return [url, file] as const
    }),
  )
  const blocks = add
    ? [
        ...p.blocks,
        ...Array.from(requested)
          .filter(([url]) => !existing.has(url))
          .map(([, file]) => fileBlock(file)),
      ]
    : p.blocks.filter((b) => !requested.has(managedFile(b) || ''))
  if (blocks.length === p.blocks.length) return p
  return db.update(p.id, { blocks }, p.rev)
}
export function updateFolder(db: Workspace, id: string, expected: number, change: Change) {
  return db.transaction(() => {
    if (!Number.isInteger(expected) || expected < 1)
      throw Error('Check the current folder revision before editing.')
    const p = folderPage(db, id, expected)
    let folder = p
    let destination: Page | undefined
    let child: Page | undefined
    switch (change.command) {
      case 'rename':
        folder = db.update(p.id, { title: folderName(change.title) }, p.rev)
        break
      case 'move':
        folder = db.update(p.id, { parent: parentPage(db, change.parent_id) }, p.rev)
        break
      case 'add_subfolder':
        child = createFolder(db, change.title, p.id, p.rev)
        break
      case 'add_files':
      case 'remove_files':
        folder = updateFiles(db, p, change.files, change.command === 'add_files')
        break
      case 'move_files': {
        if (!Number.isInteger(change.destination_revision) || change.destination_revision < 1)
          throw Error('Read the destination folder again.')
        const other = folderPage(db, change.to, change.destination_revision)
        if (other.id === p.id) throw Error('Choose another folder')
        destination = updateFiles(db, other, change.files, true)
        folder = updateFiles(db, p, change.files, false)
        break
      }
      default:
        throw Error('Choose a supported folder action')
    }
    return { folder, child, destination }
  })
}
export function folderView(db: Workspace, id: string) {
  return db.readSnapshot(() => {
    const page = folderPage(db, id)
    const files = new Set(folderItems(page))
    const trail = []
    let parent = page.parent
    const seen = new Set([page.id])
    while (parent && !seen.has(parent)) {
      seen.add(parent)
      const p = db.get(parent)
      trail.unshift({ id: p.id, title: p.title, url: pageUrl(p.id), folder: !!p.folder })
      parent = p.parent
    }
    return {
      id: page.id,
      rev: page.rev,
      locked: page.locked,
      title: page.title,
      url: pageUrl(page.id),
      trail,
      subfolders: db
        .children(page.id)
        .filter((p) => p.folder)
        .map((p) => ({ id: p.id, rev: p.rev, title: p.title, url: pageUrl(p.id) })),
      files: db
        .attachments(page.id)
        .filter((f) => files.has(f.url))
        .map(({ pages, ...file }) => file),
    }
  })
}
