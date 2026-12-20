import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { defaultProps, type BlockNoteEditor } from '@blocknote/core'
import { createReactBlockSpec } from '@blocknote/react'
import { ChevronLeft, ChevronRight, Columns2, Plus, Rows3 } from 'lucide-react'
import { describeBlock, walkBlocks, block } from '../core/blocks'
import type { Block } from '../core/types'
import { Btn } from './common'

type Editor = BlockNoteEditor<any, any, any>
export function newSection(name: string) {
  return block('tabPanel', name, {}, [block('paragraph', '')])
}
export const newTabs = () =>
  block('tabGroup', undefined, {}, [newSection('First tab'), newSection('Second tab')])
type Tab = { id: string; title: string }
function readTabs(parent: Block | undefined): Tab[] {
  const items = parent?.children?.filter((b) => b.id && b.type === 'tabPanel') || []
  return items.map((t, i) => ({ id: t.id!, title: describeBlock(t).trim() || 'Tab ' + (i + 1) }))
}
export function revealBlock(target: HTMLElement, smooth = false) {
  window.dispatchEvent(new CustomEvent('folio-reveal-block', { detail: target.dataset.id }))
  requestAnimationFrame(() =>
    target.scrollIntoView({ block: 'center', behavior: smooth ? 'smooth' : 'auto' }),
  )
}

function TabStrip({ editor, id, initial }: { editor: Editor; id: string; initial: Block }) {
  const key = useId()
  const [tabs, setTabs] = useState(() => readTabs(initial))
  const [selected, setSelected] = useState('')
  const [showAll, expand] = useState(false)
  const [editable, allow] = useState(false)
  const bar = useRef<HTMLDivElement>(null)
  const active = tabs.find((tab) => tab.id === selected) ?? tabs[0]
  const index = tabs.indexOf(active)
  const read = () => editor.getBlock(id) as Block | undefined
  useLayoutEffect(() => {
    const update = () => {
      const rows = readTabs(read())
      allow(editor.isEditable)
      setTabs((last) =>
        rows.length === last.length &&
        rows.every(({ id, title }, i) => id === last[i].id && title === last[i].title)
          ? last
          : rows,
      )
    }
    update()
    const remove = editor.onChange(update)
    const reveal = (e: Event) => {
      const blockId = (e as CustomEvent<string>).detail
      const children = read()?.children ?? []
      for (const item of children) {
        if (item.type !== 'tabPanel') continue
        if (item.id === blockId) {
          setSelected(item.id!)
          expand(true)
          return
        }
        let inside = false
        walkBlocks(item.children ?? [], (b) => {
          if (b.id === blockId) inside = true
        })
        if (inside) {
          setSelected(item.id!)
          return
        }
      }
    }
    const all = () => expand(true)
    window.addEventListener('folio-reveal-block', reveal)
    window.addEventListener('folio-show-all', all)
    return () => {
      remove()
      window.removeEventListener('folio-reveal-block', reveal)
      window.removeEventListener('folio-show-all', all)
    }
  }, [id, editor])
  useEffect(() => {
    const strip = bar.current,
      chosen = strip?.querySelector<HTMLElement>('[aria-selected=true]')
    if (strip && chosen) {
      const rect = chosen.getBoundingClientRect(),
        frame = strip.getBoundingClientRect()
      if (rect.left < frame.left) strip.scrollLeft += rect.left - frame.left - 4
      else if (rect.right > frame.right) strip.scrollLeft += rect.right - frame.right + 4
    }
    window.dispatchEvent(new Event('folio-layout'))
  }, [index, showAll, tabs.length])
  const choose = (tab: Tab, focus = false) => {
    setSelected(tab.id)
    expand(false)
    if (focus)
      requestAnimationFrame(() => bar.current?.querySelector<HTMLElement>('[aria-selected=true]')?.focus())
  }
  const add = () => {
    if (!editor.isEditable) return
    const item = newSection('Tab ' + (tabs.length + 1))
    editor.insertBlocks([item] as any, id, 'last-child')
    choose({ id: item.id!, title: '' })
    requestAnimationFrame(() => {
      const target = item.children?.[0]?.id
      if (target && editor.getBlock(target)) {
        editor.setTextCursorPosition(target, 'start')
        editor.focus()
      }
    })
  }
  const move = (direction: number) => {
    if (!editor.isEditable) return
    const children = read()?.children?.slice()
    if (!children) return
    const from = children.findIndex((c) => c.id === active?.id)
    const to = children.findIndex((c) => c.id === tabs[index + direction]?.id)
    if (from < 0 || to < 0) return
    ;[children[from], children[to]] = [children[to], children[from]]
    editor.updateBlock(id, { children } as any)
    setSelected(active.id)
  }
  // Keep all panels in the editor document. Only those that belong to this strip
  // are collapsed on screen. Printing, exports, search and undo retain every child.
  const group = '.node-tabGroup:has([data-section-key="' + CSS.escape(key) + '"]) + .bn-block-group'
  const hidden = tabs
    .filter((t) => t !== active)
    .map((t) => group + ' > .bn-block-outer[data-id="' + CSS.escape(t.id) + '"]')
    .join(',')
  const rule =
    '@media screen {' +
    (hidden ? hidden + '{display:none!important}' : '') +
    group +
    ' > .bn-block-outer > .bn-block > .node-tabPanel{display:none!important}}'
  return (
    <div
      data-section-key={key}
      contentEditable={false}
      className={'block-tabs' + (showAll ? ' expanded' : '')}
      onMouseDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {!showAll && active && createPortal(<style>{rule}</style>, document.head)}
      <div className="doc-tab-rail" role="tablist" ref={bar} aria-label="Page sections">
        {tabs.map((tab, i) => (
          <button
            role="tab"
            aria-selected={active === tab}
            title={tab.title}
            tabIndex={active === tab ? 0 : -1}
            key={tab.id}
            onClick={() => choose(tab)}
            onKeyDown={(e) => {
              const dest =
                e.key === 'ArrowLeft'
                  ? (i + tabs.length - 1) % tabs.length
                  : e.key === 'ArrowRight'
                    ? (i + 1) % tabs.length
                    : e.key === 'Home'
                      ? 0
                      : e.key === 'End'
                        ? tabs.length - 1
                        : -1
              if (dest >= 0) {
                e.preventDefault()
                choose(tabs[dest], true)
              }
            }}
          >
            <span className="truncate">{tab.title}</span>
          </button>
        ))}
        {!tabs.length && <span className="muted">No sections</span>}
      </div>
      <div className="tab-controls">
        {showAll && editable && (
          <>
            <Btn
              icon={ChevronLeft}
              size={15}
              label="Move selected tab left"
              disabled={index < 1}
              onClick={() => move(-1)}
            />
            <Btn
              icon={ChevronRight}
              size={15}
              label="Move selected tab right"
              disabled={index < 0 || index >= tabs.length - 1}
              onClick={() => move(1)}
            />
          </>
        )}
        {editable && <Btn icon={Plus} size={15} label="Add tab" onClick={add} />}
        <Btn
          icon={showAll ? Columns2 : Rows3}
          size={15}
          label={showAll ? 'Show one tab' : editable ? 'Show all and edit tab titles' : 'Show all tabs'}
          onClick={() => expand(!showAll)}
        />
      </div>
    </div>
  )
}
export const tabPanel = createReactBlockSpec(
  { type: 'tabPanel', propSchema: defaultProps, content: 'inline' },
  {
    render: ({ contentRef }) => <div className="tab-section-name" ref={contentRef} />,
  },
)()
export const tabGroup = createReactBlockSpec(
  { type: 'tabGroup', propSchema: {}, content: 'none' },
  {
    render: ({ block, editor }) => (
      <TabStrip id={block.id} editor={editor as Editor} initial={block as Block} />
    ),
  },
)()
