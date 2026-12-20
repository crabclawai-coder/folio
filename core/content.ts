import { cloneBlocks, describeBlock, walkBlocks } from './blocks'
import { isLink, linkedUrl, type Block, type Page } from './types'

type TextRun = { type: 'text'; text: string; styles: Record<string, string | boolean> }
type Span = TextRun | { type: 'link'; href: string; content: TextRun[] }
type Chunk = { run: TextRun; href?: string; left: number; right: number }

export function listBlocks(page: Page) {
  const results: {
    id: string
    url: string
    parent: string | null
    depth: number
    type: string
    markdown: string
    checked?: boolean
    children: number
  }[] = []
  function collect(nodes: Block[], parent: string | null, depth: number) {
    for (const b of nodes) {
      results.push({
        id: b.id!,
        url: linkedUrl(page.id, undefined, b.id),
        parent,
        depth,
        type: b.type,
        markdown: describeBlock(b, true),
        checked: b.type === 'checkListItem' ? !!b.props?.checked : undefined,
        children: b.children?.length ?? 0,
      })
      if (b.children?.length) collect(b.children, b.id!, depth + 1)
    }
  }
  collect(page.blocks, null, 0)
  return results
}
export function locateBlock(
  nodes: Block[],
  id: string,
): { item: Block; list: Block[]; index: number; parent?: Block } {
  function find(list: Block[], parent?: Block): ReturnType<typeof locateBlock> | undefined {
    for (const [index, item] of list.entries()) {
      if (item.id === id) return { item, list, index, parent }
      const child = item.children?.length && find(item.children, item)
      if (child) return child
    }
  }
  const hit = find(nodes)
  if (!hit) throw Error('Block not found on the selected page.')
  return hit
}
export interface PassageEdit {
  quote: string
  replacement?: string
  styles?: Record<string, string | boolean>
  href?: string | null
  block?: string
}
export function findPassage(blocks: Block[], edit: PassageEdit) {
  if (!edit.quote || !edit.quote.trim()) throw Error('Choose a unique passage of text.')
  if (edit.href && !isLink(edit.href)) throw Error('Use a web, email, phone or local address for links.')
  const matches: { source: Span[]; from: number; to: number; pieces: Chunk[]; id: string; code: boolean }[] =
    []
  const scan = (raw: unknown, id: string, code: boolean) => {
    if (!Array.isArray(raw)) return
    const pieces: Chunk[] = []
    let text = ''
    function add(run: TextRun, href?: string) {
      if (typeof run.text !== 'string') return
      pieces.push({ run, href, left: text.length, right: text.length + run.text.length })
      text += run.text
    }
    for (const part of raw as Span[]) {
      if (part.type === 'link') part.content.forEach((s) => add(s, part.href))
      else if (part.type === 'text') add(part)
      else return
    }
    const from = text.indexOf(edit.quote)
    if (from < 0) return
    if (text.indexOf(edit.quote, from + 1) !== -1)
      throw Error('This quote appears more than once. Choose a longer passage.')
    matches.push({ source: raw, from, to: from + edit.quote.length, pieces, id, code })
  }
  walkBlocks(blocks, (b) => {
    if (edit.block && b.id !== edit.block) return
    if (b.content?.type === 'tableContent') {
      for (const row of b.content.rows)
        for (const cell of row.cells) scan(Array.isArray(cell) ? cell : cell.content, b.id!, false)
    } else scan(b.content, b.id!, b.type === 'codeBlock')
  })
  if (matches.length !== 1)
    throw Error('The quote changed or is not unique. Choose one passage in a single block or table cell.')
  return matches[0]
}
export function editPassage(blocks: Block[], edit: PassageEdit) {
  const { source, from, to, pieces, id, code } = findPassage(blocks, edit)
  if (code && (edit.styles || edit.href !== undefined))
    throw Error('Code blocks only support plain text replacements.')
  const included = pieces.filter((p) => p.right > from && p.left < to)
  const addresses = new Set(included.map((p) => p.href))
  if (edit.replacement !== undefined && edit.href === undefined && addresses.size > 1)
    throw Error('This selection crosses a link boundary. Edit the link text separately.')
  const next: Span[] = []
  const emit = (run: TextRun, text: string, href: string | undefined, selected = false) => {
    if (!text) return
    const styles = { ...run.styles }
    if (selected && edit.styles)
      for (const [style, value] of Object.entries(edit.styles)) {
        if (!value || value === 'default') delete styles[style]
        else styles[style] = value
      }
    const span: TextRun = { ...run, text, styles }
    if (href) {
      const prev = next.at(-1)
      if (prev?.type === 'link' && prev.href === href) prev.content.push(span)
      else next.push({ type: 'link', href, content: [span] })
    } else next.push(span)
  }
  let replaced = false
  for (const { run, left, right, href } of pieces) {
    if (right <= from || left >= to) {
      emit(run, run.text, href)
      continue
    }
    const start = Math.max(0, from - left),
      end = Math.min(to - left, run.text.length)
    emit(run, run.text.slice(0, start), href)
    const link = edit.href === undefined ? href : edit.href || undefined
    if (edit.replacement === undefined) emit(run, run.text.slice(start, end), link, true)
    else if (!replaced) {
      emit(run, edit.replacement, link, true)
      replaced = true
    }
    emit(run, run.text.slice(end), href)
  }
  source.splice(0, source.length, ...next)
  return id
}

export type BlockMove = {
  block_id: string
  copy?: boolean
  position: 'before' | 'after' | 'start' | 'end' | 'child'
  anchor?: string
}
export function transferBlock(source: Page, dest: Page, opt: BlockMove) {
  const old = locateBlock(source.blocks, opt.block_id)
  const same = source.id === dest.id
  if (old.item.type === 'column') throw Error('Move the whole column layout, or a block inside the column.')
  const next = opt.copy ? cloneBlocks([old.item])[0] : old.item
  if (!opt.copy && same && opt.anchor) {
    let below = false
    walkBlocks([next], (b) => {
      if (b.id === opt.anchor) below = true
    })
    if (below) throw Error('Cannot move a block inside itself.')
  }
  if (!opt.copy && !same) {
    const ids = new Set<string>()
    walkBlocks([next], (b) => {
      if (b.id) ids.add(b.id)
    })
    walkBlocks(dest.blocks, (b) => {
      if (b.id && ids.has(b.id)) throw Error('These pages contain overlapping block IDs. Use a copy.')
    })
  }
  if (!opt.copy) {
    if (old.list.length === 1 && old.parent?.type === 'column')
      throw Error('Keep at least one block in the source column.')
    old.list.splice(old.index, 1)
  }
  if (opt.position === 'start') dest.blocks.unshift(next)
  else if (opt.position === 'end') dest.blocks.push(next)
  else {
    if (!opt.anchor) throw Error('Supply the destination anchor block ID.')
    const target = locateBlock(dest.blocks, opt.anchor)
    if (opt.position === 'child') {
      if (['columnList', 'table', 'divider', 'image', 'audio', 'video', 'file'].includes(target.item.type))
        throw Error('Choose a text block for nesting.')
      target.item.children ??= []
      target.item.children.push(next)
    } else {
      if (target.parent?.type === 'columnList') throw Error('Choose a block inside the column.')
      target.list.splice(target.index + (opt.position === 'after' ? 1 : 0), 0, next)
    }
  }
  return next.id!
}
