import { useLayoutEffect, useRef, useState } from 'react'
import { revealBlock } from './BlockTabs'
import { MessageSquare } from 'lucide-react'
import { useApp } from './common'
import type { Page } from '../core/types'

export function selectionBlock(node: Node | null) {
  const el = node instanceof Element ? node : node?.parentElement
  return el?.closest<HTMLElement>('.bn-block-content')?.closest<HTMLElement>('[data-id]')?.dataset.id
}
export function locateComment(page: string, block: string) {
  const root = document.querySelector<HTMLElement>(
    'article[data-id="' + CSS.escape(page) + '"] .rich-editor [data-id="' + CSS.escape(block) + '"]',
  )
  if (!root) return false
  const target = root
  revealBlock(target)
  target.classList.add('linked-highlight')
  window.setTimeout(() => target.classList.remove('linked-highlight'), 2200)
  return true
}
// Use native text ranges so the editor's document and undo stack remain unchanged.
function quoteRange(root: HTMLElement, quote: string, id: string) {
  if (!quote) return
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let whole = ''
  const pieces: { node: Node; start: number; end: number }[] = []
  while (walker.nextNode()) {
    const node = walker.currentNode
    const control = node.parentElement?.closest('button,[contenteditable="false"]')
    if (selectionBlock(node) !== id || (control && root.contains(control))) continue
    const start = whole.length
    whole += node.textContent || ''
    pieces.push({ node, start, end: whole.length })
  }
  const from = whole.indexOf(quote),
    to = from + quote.length
  if (from < 0 || whole.indexOf(quote, from + 1) !== -1) return
  const start = pieces.find((n) => n.start <= from && n.end > from),
    end = pieces.find((n) => n.start < to && n.end >= to)
  if (!start || !end) return
  const range = new Range()
  range.setStart(start.node, from - start.start)
  range.setEnd(end.node, to - end.start)
  return range
}
type Badge = { id: string; top: number; count: number }
export function AnnotationRail({ p }: { p: Page }) {
  const { doc, index, act } = useApp()
  const host = useRef<HTMLDivElement>(null)
  const [badges, set] = useState<Badge[]>([])
  useLayoutEffect(() => {
    const rail = host.current,
      editor = rail?.parentElement
    if (!editor || doc?.id !== p.id) return
    const threads = index.comments.filter((c) => c.page === p.id && c.block && !c.parent && !c.resolved)
    if (!threads.length) {
      set([])
      return
    }
    const key = 'folio-quote'
    let frame = 0
    const draw = () => {
      const ranges: Range[] = []
      const marks: Badge[] = []
      const base = editor.getBoundingClientRect().top
      for (const c of threads) {
        const row = editor.querySelector<HTMLElement>(
          '[data-id="' + CSS.escape(c.block!) + '"] .bn-block-content',
        )
        if (!row || !row.offsetHeight) continue
        const range = quoteRange(row, c.quote, c.block!)
        if (range) ranges.push(range)
        if (c.quote && !range) continue
        const top = Math.max(
          0,
          Math.round((range?.getClientRects()[0]?.top ?? row.getBoundingClientRect().top) - base) - 3,
        )
        const prior = marks.find((m) => Math.abs(m.top - top) < 23)
        if (prior) prior.count++
        else marks.push({ top, id: c.id, count: 1 })
      }
      if (CSS.highlights) CSS.highlights.set(key, new Highlight(...ranges))
      set((old) => (JSON.stringify(old) === JSON.stringify(marks) ? old : marks))
    }
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(draw)
    }
    const resize = new ResizeObserver(schedule)
    resize.observe(editor)
    window.addEventListener('folio-layout', schedule)
    const mutation = new MutationObserver(schedule)
    const body = editor.querySelector('.bn-container')
    if (body) mutation.observe(body, { subtree: true, characterData: true, childList: true })
    schedule()
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
      window.removeEventListener('folio-layout', schedule)
      mutation.disconnect()
      CSS.highlights?.delete(key)
    }
  }, [p.id, doc?.id, p.blocks, index.comments])
  return (
    <div className="annotation-rail" ref={host} contentEditable={false}>
      {badges.map((m) => (
        <button
          key={m.id}
          style={{ top: m.top }}
          onClick={() => act('focusComment', m.id)}
          title="Open discussion"
          aria-label={'Open ' + m.count + ' ' + (m.count === 1 ? 'discussion' : 'discussions')}
        >
          <MessageSquare size={14} />
          {m.count > 1 && m.count}
        </button>
      ))}
    </div>
  )
}
