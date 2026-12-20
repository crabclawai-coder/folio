import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { block, parseMarkdown } from './blocks'
import { type Block } from './types'
import type { Workspace } from './store'

export type Clip = {
  title: string
  content: string
  url: string
  format: 'text' | 'markdown'
  truncated?: boolean
}
export type ClipInput = Clip & {
  parent?: string | null
  rev?: number
  url_field?: string
  add_url?: boolean
  note?: string
}
const ticket = /^[a-f0-9]{32}$/
export const clipId = (href: string) => /^folio:\/\/clip\/([a-f0-9]{32})$/.exec(href)?.[1]
export function webAddress(input: string) {
  const raw = input.trim()
  if (!raw) return ''
  try {
    if (raw.length > 4096) throw Error()
    const url = new URL(raw)
    if (url.username || url.password || !['http:', 'https:'].includes(url.protocol)) throw Error()
    for (const name of [...url.searchParams.keys()]) {
      if (
        /^(?:utm_|fbclid|gclid|x-amz-|x-goog-)|token|session|sig(nature)?$|credential|^key$|password|secret|^auth|^code$|api[-_]?key/i.test(
          name,
        )
      )
        url.searchParams.delete(name)
    }
    if (!/^#[\p{L}\d_-]{1,120}$/u.test(url.hash)) url.hash = ''
    return url.href
  } catch {
    throw Error('Use a web address beginning with https:// or http:// and without a login.')
  }
}
export function checkedClip(item: Clip): Clip {
  if (
    !item ||
    typeof item.title !== 'string' ||
    typeof item.url !== 'string' ||
    typeof item.content !== 'string' ||
    !['markdown', 'text'].includes(item.format)
  )
    throw Error('This clip is incomplete.')
  if (item.title.length > 500 || item.content.length > 300000)
    throw Error('Choose a shorter title or passage.')
  const url = webAddress(item.url)
  const content = item.content.trim()
  if (!url && !content) throw Error('Add a web address or some text first.')
  return {
    url,
    title:
      item.title.replace(/[\n\r\t]+/g, ' ').trim() ||
      (url ? new URL(url).hostname : content.slice(0, 90).split('\n')[0]),
    content,
    format: item.format,
    truncated: !!item.truncated,
  }
}
export function clipboardClip(plain: string): Clip {
  const text = plain.trim()
  if (text.length > 300000) throw Error('Select up to 300,000 characters for one clip.')
  const link = /^https?:\/\/[^\s]+$/i.test(text)
  if (link) {
    const url = webAddress(text)
    return { url, title: new URL(url).hostname, content: '', format: 'text' }
  }
  return { title: text.split('\n')[0].slice(0, 100), content: text, url: '', format: 'text' }
}
function clipBlocks(item: Clip, note = '') {
  const blocks: Block[] = []
  if (item.url)
    blocks.push(
      block('paragraph', [
        { type: 'link', href: item.url, content: [{ type: 'text', text: item.url, styles: {} }] },
      ]),
    )
  if (note.trim()) blocks.push(block('quote', note.trim()))
  if (item.content) {
    // A website cannot create references to a local page or local attachment.
    const content = item.content.replace(/folio(?:-asset)?:\/\//gi, 'folio link · ')
    blocks.push(
      ...(item.format === 'markdown'
        ? parseMarkdown(content)
        : content.split(/\n\n+/).map((s) => block('paragraph', s))),
    )
  }
  return blocks
}
export function saveClip(db: Workspace, input: ClipInput) {
  const item = checkedClip(input)
  const blocks = clipBlocks(item, input.note)
  return db.transaction(() => {
    const destination = input.parent ? db.get(input.parent) : null
    if (destination?.locked) throw Error('Choose an unlocked destination.')
    const props: Record<string, string> = {}
    if (destination?.db && item.url && (input.url_field || input.add_url)) {
      if (destination.rev !== input.rev) throw Error('The destination changed. Review its properties again.')
      const schema = destination.db
      if (input.add_url) {
        const taken = new Set(
          [schema.title, ...schema.fields.map((f) => f.name)].map((k) => k.toLocaleLowerCase()),
        )
        let name = 'URL',
          suffix = 1
        while (taken.has(name.toLowerCase())) name = 'Source URL' + (suffix++ === 1 ? '' : ' ' + (suffix - 1))
        schema.fields.push({ name, type: 'url' })
        for (const v of schema.views) if (v.type !== 'form' && v.visible) v.visible.push(name)
        db.update(destination.id, { db: schema }, input.rev)
        props[name] = item.url
      } else if (input.url_field) {
        if (!schema.fields.some((f) => f.name === input.url_field && f.type === 'url'))
          throw Error('Choose a URL property.')
        props[input.url_field] = item.url
      }
    }
    return db.create({
      title: item.title,
      parent: destination?.id ?? null,
      icon: '🔖',
      props,
      source: 'folio:clip:' + randomUUID(),
      blocks,
    })
  })
}

// Only a random, single-use ticket crosses Launch Services. Pending clips stay in this Mac account.
const folder = (root: string) => join(root, 'Pending clips')
function entry(root: string, key: string) {
  if (!ticket.test(key)) throw Error('Invalid clip reference.')
  const dir = folder(root)
  if (existsSync(dir) && !lstatSync(dir).isDirectory()) throw Error('Check the local clip folder.')
  return join(dir, key + '.json')
}
export function queuedClips(root: string) {
  const dir = folder(root)
  if (!existsSync(dir) || !lstatSync(dir).isDirectory()) return []
  return readdirSync(dir)
    .filter((name) => /^[a-f0-9]{32}\.json$/.test(name))
    .flatMap((name) => {
      const key = name.slice(0, -5)
      try {
        const stats = lstatSync(entry(root, key))
        return stats.isFile() && stats.size <= 2400000 ? [{ key, time: stats.mtimeMs }] : []
      } catch {
        return []
      }
    })
    .sort((a, b) => b.time - a.time)
}
export function queueClip(root: string, input: Clip) {
  const item = checkedClip(input)
  if (queuedClips(root).length >= 40) throw Error('Review the pending clips in Folio first.')
  const key = randomUUID().replaceAll('-', '')
  const full = entry(root, key)
  mkdirSync(folder(root), { recursive: true, mode: 0o700 })
  writeFileSync(full, JSON.stringify(item), { mode: 0o600, flag: 'wx' })
  return key
}
export function readClip(root: string, key: string): Clip {
  try {
    const path = entry(root, key),
      stat = lstatSync(path)
    if (!stat.isFile() || stat.size > 2400000) throw Error()
    return checkedClip(JSON.parse(readFileSync(path, 'utf-8')))
  } catch {
    throw Error('This web clip has already been handled or is unavailable.')
  }
}
export function releaseClip(root: string, key: string) {
  readClip(root, key)
  unlinkSync(entry(root, key))
}
