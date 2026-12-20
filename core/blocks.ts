import { marked } from 'marked'
import { isLink, isLocalFile, uid, type Block } from './types'

const decode = (s: string) =>
  s.replace(
    /&(amp|lt|gt|quot|nbsp|#39);/g,
    (_, k: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', '#39': "'" })[k] || '',
  )
type Style = Record<string, boolean | string>
type Span = { type: 'text'; text: string; styles: Style } | { type: 'link'; href: string; content: Span[] }
function inline(tokens: any[], styles: Style = {}): Span[] {
  const out: Span[] = []
  function text(t: string, sty: Style = styles) {
    if (t) out.push({ type: 'text', text: t, styles: sty })
  }
  for (const x of tokens ?? []) {
    switch (x.type) {
      case 'checkbox':
        // Loose Markdown lists put the marker inside the first paragraph.
        // The surrounding block already owns the checked state.
        break
      case 'strong':
      case 'em':
      case 'del':
        out.push(
          ...inline(x.tokens, {
            ...styles,
            [x.type === 'strong' ? 'bold' : x.type === 'em' ? 'italic' : 'strike']: true,
          }),
        )
        break
      case 'codespan':
        text(x.text, { ...styles, code: true })
        break
      case 'br':
        text('\n')
        break
      case 'link':
      case 'image': {
        const content = inline(
          x.tokens?.length ? x.tokens : [{ type: 'text', text: x.text || x.href }],
          styles,
        )
        if (isLink(x.href))
          out.push({
            type: 'link',
            href: x.href,
            content: content.flatMap<Span>((s) => (s.type === 'link' ? s.content : [s])),
          })
        else out.push(...content)
        break
      }
      case 'html':
        if (/<br\s*\/?>/i.test(x.raw)) text('\n')
        else text(x.raw)
        break
      default:
        if (x.tokens) out.push(...inline(x.tokens, styles))
        else text(decode(x.text ?? x.raw ?? ''))
    }
  }
  return out
}
export function block(
  type: string,
  content?: any,
  props: Record<string, any> = {},
  children: Block[] = [],
): Block {
  return {
    id: uid(),
    type,
    props,
    children,
    ...(content !== undefined
      ? { content: typeof content === 'string' ? [{ type: 'text', text: content, styles: {} }] : content }
      : {}),
  }
}
function fromTokens(tokens: any[]): Block[] {
  const out: Block[] = []
  for (const t of tokens) {
    switch (t.type) {
      case 'space':
      case 'def':
        break
      case 'heading':
        out.push(block('heading', inline(t.tokens), { level: Math.min(3, t.depth) }))
        break
      case 'hr':
        out.push(block('divider'))
        break
      case 'code':
        out.push(block('codeBlock', t.text, { language: t.lang?.split(' ')[0] || 'text' }))
        break
      case 'blockquote': {
        const [first, ...rest] = fromTokens(t.tokens)
        out.push(block('quote', first?.content ?? [], {}, [...(first?.children || []), ...rest]))
        break
      }
      case 'list':
        for (const item of t.items) {
          const parts = item.tokens.filter((token: any) => token.type !== 'checkbox')
          const fst = parts[0]
          const hasText = ['text', 'paragraph'].includes(fst?.type)
          const tokens = hasText ? (fst.tokens ?? [fst]) : []
          const child = fromTokens(parts.slice(hasText ? 1 : 0))
          const type = item.task ? 'checkListItem' : t.ordered ? 'numberedListItem' : 'bulletListItem'
          out.push(block(type, inline(tokens), item.task ? { checked: !!item.checked } : {}, child))
        }
        break
      case 'table': {
        const rows = [t.header, ...t.rows].map((row) => ({
          cells: row.map((cell: any) => inline(cell.tokens)),
        }))
        out.push(
          block('table', {
            type: 'tableContent',
            rows,
            columnWidths: new Array(t.header.length).fill(undefined),
            headerRows: 1,
          }),
        )
        break
      }
      case 'paragraph':
      case 'text': {
        const tokens = t.tokens || [{ type: 'text', text: t.text }]
        if (tokens.length === 1 && tokens[0].type === 'image' && isLocalFile(tokens[0].href)) {
          const image = tokens[0]
          out.push(
            block('image', undefined, { url: image.href, name: image.text, caption: image.title ?? '' }),
          )
          break
        }
        out.push(block('paragraph', inline(tokens)))
        break
      }
      default:
        out.push(block('paragraph', t.text || t.raw || ''))
    }
  }
  return out
}
export function parseMarkdown(text = ''): Block[] {
  if (!text.trim()) return []
  return fromTokens(marked.lexer(text.replace(/\r\n/g, '\n'), { gfm: true, breaks: true }))
}
function textOf(c: any, md = false): string {
  if (!c) return ''
  if (typeof c === 'string') return c
  if (Array.isArray(c)) return c.map((s) => textOf(s, md)).join('')
  if (c.type === 'tableContent') {
    const rows = c.rows.map((r: any) =>
      r.cells.map((cell: any) => textOf(cell, md).replaceAll('|', '\\|').replaceAll('\n', ' ')),
    )
    if (md && rows.length)
      rows.splice(
        1,
        0,
        rows[0].map(() => '---'),
      )
    return rows.map((r: string[]) => (md ? '| ' + r.join(' | ') + ' |' : r.join(' · '))).join('\n')
  }
  if (c.type === 'link') return md ? '[' + textOf(c.content, md) + '](' + c.href + ')' : textOf(c.content, md)
  if (c.content) return textOf(c.content, md)
  let s = c.text || ''
  if (!md) return s
  if (c.styles?.code) s = '`' + s.replaceAll('`', '\\`') + '`'
  if (c.styles?.bold) s = '**' + s + '**'
  if (c.styles?.italic) s = '*' + s + '*'
  if (c.styles?.strike) s = '~~' + s + '~~'
  return s
}
export function describeBlock(b: Block, md = false): string {
  const s = textOf(b.content, md),
    p = b.props ?? {}
  if (['image', 'video', 'audio', 'file'].includes(b.type))
    return md
      ? (b.type === 'image' ? '!' : '') + '[' + (p.name || p.caption || b.type) + '](' + p.url + ')'
      : p.caption || p.name || b.type
  if (b.type === 'button' && p.recipe) return p.title || 'Page action'
  if (['linkedDatabase', 'syncedPage', 'pageLink', 'button'].includes(b.type))
    return md ? '[' + (p.title || 'Linked page') + '](folio://page/' + p.page + ')' : p.title || ''
  if (b.type === 'equation') return md ? '$$' + p.tex + '$$' : p.tex || ''
  if (b.type === 'starterAction')
    return md ? '[Original Notion button](' + p.url + ')' : 'Original Notion button'
  if (!md) return s
  switch (b.type) {
    case 'heading':
      return '#'.repeat(p.level || 1) + ' ' + s
    case 'checkListItem':
      return '- [' + (p.checked ? 'x' : ' ') + '] ' + s
    case 'numberedListItem':
      return '1. ' + s
    case 'bulletListItem':
      return '- ' + s
    case 'tabPanel':
      return '### ' + s
    case 'toggleListItem':
      return '- ▸ ' + s
    case 'quote':
    case 'callout':
      return '> ' + s.replaceAll('\n', '\n> ')
    case 'codeBlock':
      return '```' + (p.language || '') + '\n' + s + '\n```'
    case 'divider':
      return '---'
    default:
      return s
  }
}
export function blocksText(blocks: Block[], md = false, level = 0): string {
  return blocks
    .map((b, i) => {
      const content = describeBlock(b, md)
      const text =
        md && level
          ? content
              .split('\n')
              .map((line) => '    '.repeat(level) + line)
              .join('\n')
          : content
      const nested = b.children?.length ? '\n' + blocksText(b.children, md, level + 1) : ''
      const sep =
        i === 0
          ? ''
          : md && !(b.type.endsWith('ListItem') && blocks[i - 1].type.endsWith('ListItem'))
            ? '\n\n'
            : '\n'
      return sep + text + nested
    })
    .join('')
}
export function walkBlocks(arr: Block[], f: (b: Block) => void) {
  for (const b of arr) {
    f(b)
    if (b.children?.length) walkBlocks(b.children, f)
  }
}
export function cloneBlocks(arr: Block[]) {
  const next = structuredClone(arr)
  walkBlocks(next, (b) => {
    b.id = uid()
  })
  return next
}
const types = new Set([
  'paragraph',
  'heading',
  'quote',
  'codeBlock',
  'table',
  'divider',
  'checkListItem',
  'bulletListItem',
  'numberedListItem',
  'toggleListItem',
  'audio',
  'video',
  'file',
  'image',
  'callout',
  'linkedDatabase',
  'syncedPage',
  'toc',
  'equation',
  'button',
  'columnList',
  'column',
  'pageLink',
  'nestedColumns',
  'tabGroup',
  'tabPanel',
  'starterAction',
])
export function validatedBlocks(blocks: Block[]): Block[] {
  const ids = new Set<string>()
  function check(arr: Block[], level = 0) {
    if (!Array.isArray(arr) || level > 60) throw Error('Invalid or unusually deep block list')
    for (const b of arr) {
      if (!types.has(b?.type)) throw Error('Unknown block type ' + b?.type)
      if (!b.id || ids.has(b.id)) b.id = uid()
      ids.add(b.id)
      if (b.type === 'table' && (!Array.isArray(b.content?.rows) || !b.content.rows.length))
        throw Error('The table has no rows')
      if (b.children) check(b.children, level + 1)
    }
  }
  check(blocks)
  return blocks
}
export function editBlock(
  blocks: Block[],
  id: string,
  action: 'replace' | 'after' | 'before' | 'delete' | 'check',
  replacement: Block[],
  checked?: boolean,
) {
  function edit(arr: Block[]): boolean {
    const i = arr.findIndex((b) => b.id === id)
    if (i < 0) return arr.some((b) => !!b.children && edit(b.children))
    if (action === 'check') {
      if (arr[i].type !== 'checkListItem') throw Error('The block is not a check list item')
      arr[i].props = { ...arr[i].props, checked: checked ?? true }
    } else {
      if (arr[i].type === 'column') throw Error('Edit a block inside the column or the entire column layout.')
      if (action === 'replace' && replacement.length) {
        replacement[0].id = arr[i].id
        if (arr[i].children?.length) {
          replacement[0].children = [...(replacement[0].children ?? []), ...arr[i].children!]
        }
      }
      arr.splice(
        i + (action === 'after' ? 1 : 0),
        ['replace', 'delete'].includes(action) ? 1 : 0,
        ...(action === 'delete' ? [] : replacement),
      )
    }
    return true
  }
  if (!edit(blocks)) throw Error('Block does not exist on that page')
  return blocks
}
