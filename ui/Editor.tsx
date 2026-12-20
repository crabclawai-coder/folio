import { dateOptions, dateTitle, dateHref, type DateMark } from '../core/mentions'
import { FillRow, TemplateBar } from './RowTemplates'
import { emptyRow } from '../core/templates'
import { PageCover } from './Appearance'
import { tabGroup, tabPanel, newTabs, revealBlock } from './BlockTabs'
import { WikiHeader, ReviewTable, type WikiTab } from './Wiki'
import { BadgeCheck } from 'lucide-react'
import { AnnotationRail } from './Annotations'
import { TaskDetails } from './Projects'
import React, { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react'
import {
  BlockNoteSchema,
  defaultBlockSpecs,
  defaultProps,
  filterSuggestionItems,
  insertOrUpdateBlockForSlashMenu,
} from '@blocknote/core'
import {
  createReactBlockSpec,
  getDefaultReactSlashMenuItems,
  SuggestionMenuController,
  useCreateBlockNote,
  type DefaultReactSuggestionItem,
} from '@blocknote/react'
import { BlockNoteView } from '@blocknote/mantine'
import { en } from '@blocknote/core/locales'
import {
  withMultiColumn,
  multiColumnDropCursor,
  getMultiColumnSlashMenuItems,
  locales,
} from '@blocknote/xl-multi-column'
import katex from 'katex'
import 'katex/dist/katex.min.css'
import {
  ArrowUpRight,
  CalendarDays,
  PanelsTopLeft,
  ChevronDown,
  ChevronRight,
  Database,
  ExternalLink,
  FilePlus2,
  FileText,
  Image,
  LayoutTemplate,
  Lightbulb,
  Link,
  Link2,
  MessageSquare,
  MousePointer2,
  Plus,
  Repeat,
  Sigma,
  Smile,
  Sparkles,
  TableOfContents,
} from 'lucide-react'
import { isLink, isLocalFile, pageUrl, type Page, type Summary, type Block } from '../core/types'
import { describeBlock, walkBlocks } from '../core/blocks'
import { Btn, IconOf, Input, Modal, PageLink, run, upload, useApp } from './common'
import { PageProperties } from './Properties'
import { MeetingStrip } from './Meetings'
import { DatabaseView } from './Database'
import { PageFiles, FolderPage } from './Files'
import { FolderPlus } from 'lucide-react'

export function headings(blocks: Block[]) {
  const entries: { id: string; title: string; level: number }[] = []
  walkBlocks(blocks, (b) => {
    if (b.type === 'heading' && b.id)
      entries.push({ id: b.id, title: describeBlock(b), level: b.props?.level || 1 })
  })
  return entries
}
export function Outline() {
  const { doc } = useApp(),
    items = headings(doc?.blocks ?? [])
  return (
    <div className="contents" contentEditable={false}>
      {items.length ? (
        items.map((h) => (
          <button
            key={h.id}
            style={{ paddingLeft: h.level * 13 }}
            onClick={() => {
              const target = document.querySelector<HTMLElement>('[data-id="' + CSS.escape(h.id) + '"]')
              if (target) revealBlock(target, true)
            }}
          >
            {h.title}
          </button>
        ))
      ) : (
        <span className="muted">Headings will appear here.</span>
      )}
    </div>
  )
}
function Linked({ id, view }: { id: string; view?: string }) {
  const { byId, doc } = useApp()
  const page = byId.get(id)
  if (!page || page.trashed) return <span className="muted">Linked database unavailable</span>
  return (
    <div className="linked-view" contentEditable={false} onMouseDown={(e) => e.stopPropagation()}>
      {page.db && page.id !== doc?.id ? (
        <DatabaseView db={page} initial={view} embedded />
      ) : (
        <PageLink id={id} />
      )}
    </div>
  )
}
const EditingMirror = React.createContext(false)
function SharedPreview({ blocks }: { blocks: Block[] }) {
  const spans = (parts: any[]): React.ReactNode =>
    parts.map((part, i) => {
      if (part.type === 'link')
        return (
          <a key={i} href={isLink(part.href) ? part.href : undefined}>
            {spans(part.content)}
          </a>
        )
      const s = part.styles || {}
      const css: React.CSSProperties = {
        fontWeight: s.bold ? '650' : undefined,
        fontStyle: s.italic ? 'italic' : undefined,
        textDecoration: [s.underline ? 'underline' : '', s.strike ? 'line-through' : '']
          .filter(Boolean)
          .join(' '),
      }
      return s.code ? (
        <code key={i} style={css}>
          {part.text}
        </code>
      ) : (
        <span key={i} style={css}>
          {part.text}
        </span>
      )
    })
  return (
    <>
      {blocks.map((b, i) => {
        const content = Array.isArray(b.content) ? spans(b.content) : describeBlock(b)
        const prefix =
          b.type === 'checkListItem'
            ? b.props?.checked
              ? '☑ '
              : '☐ '
            : b.type === 'bulletListItem'
              ? '• '
              : b.type === 'numberedListItem'
                ? i + 1 + '. '
                : b.type === 'callout'
                  ? (b.props?.icon || '💡') + ' '
                  : ''
        return (
          <div className="shared-line" key={b.id}>
            {b.type === 'divider' ? (
              <hr />
            ) : b.type === 'heading' ? (
              <strong>{content}</strong>
            ) : b.type === 'codeBlock' ? (
              <pre>{content}</pre>
            ) : b.props?.page ? (
              <PageLink id={b.props.page} />
            ) : b.props?.url && isLocalFile(b.props.url) ? (
              <a href={b.props.url}>{b.props.name || 'Attachment'}</a>
            ) : (
              <>
                {prefix}
                {content}
              </>
            )}
            {!!b.children?.length && (
              <div className="shared-indent">
                <SharedPreview blocks={b.children} />
              </div>
            )}
          </div>
        )
      })}
    </>
  )
}
function Synced({ id }: { id: string }) {
  const { byId, nav, doc } = useApp()
  const p = byId.get(id)
  const [source, setSource] = useState<Page | null>(null),
    [editing, edit] = useState<Page | null>(null)
  const nested = React.useContext(EditingMirror)
  useEffect(() => {
    let valid = true
    if (!nested && p && !p.trashed)
      void run<Page>('get', { id }).then((page) => {
        if (valid) setSource(page)
      })
    return () => {
      valid = false
    }
  }, [id, p?.rev, nested])
  if (!p || p.trashed) return <span className="muted">Synced page unavailable</span>
  if (nested || doc?.id === id) return <PageLink id={id} />
  return (
    <section className="synced" contentEditable={false} onMouseDown={(e) => e.stopPropagation()}>
      <header>
        <button className="truncate" onClick={() => nav(id, true)}>
          <Repeat size={14} />
          {p.title || 'Synced block'} <ArrowUpRight size={13} />
        </button>
        {source && !p.locked && !doc?.locked && (
          <Btn className="border" size={14} onClick={() => edit(source)}>
            Edit synced content
          </Btn>
        )}
      </header>
      <div className="synced-body">
        {source ? (
          source.blocks.length ? (
            <SharedPreview blocks={source.blocks} />
          ) : (
            <span className="muted">Edit this block to share its content across pages.</span>
          )
        ) : (
          p.preview
        )}
      </div>
      {editing && <SyncedEditor p={editing} close={() => edit(null)} />}
    </section>
  )
}
function SyncedEditor({ p, close }: { p: Page; close: () => void }) {
  const { theme, update, toast, create } = useApp()
  const [issue, fail] = useState(''),
    [title, rename] = useState(p.title),
    [busy, wait] = useState(false)
  const dirty = useRef(false)
  const editor = useCreateBlockNote(
    {
      schema,
      initialContent: p.blocks.length ? (p.blocks as any) : undefined,
      uploadFile: upload,
      links: { isValidLink: isLink, onClick: () => true },
      dictionary,
    },
    [p.id],
  )
  const save = async (copy = false) => {
    wait(true)
    try {
      const data = { title, blocks: editor.document as Block[] }
      if (copy) await create({ ...data, title: title + ' · recovered' }, false)
      else await update(p.id, data, p.rev)
      close()
      toast(copy ? 'Saved as a separate page' : 'Synced content updated')
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  const discard = () => {
    if (!busy && (!dirty.current || window.confirm('Discard the unsaved changes to this synced block?')))
      close()
  }
  return (
    <EditingMirror.Provider value={true}>
      <Modal
        title="Edit synced content"
        width={720}
        close={discard}
        footer={
          <>
            <Btn onClick={discard}>Cancel</Btn>
            {issue && (
              <Btn className="border" disabled={busy} onClick={() => save(true)}>
                Save a separate copy
              </Btn>
            )}
            <Btn className="primary" disabled={busy} onClick={() => save()}>
              Save everywhere
            </Btn>
          </>
        }
      >
        <div className="mirror-modal">
          <input
            aria-label="Synced heading"
            value={title}
            placeholder="Synced block"
            onChange={(e) => {
              rename(e.target.value)
              dirty.current = true
            }}
          />
          <div className="rich-editor">
            <BlockNoteView
              theme={theme}
              editor={editor}
              onChange={() => {
                dirty.current = true
              }}
            />
          </div>
        </div>
        {issue && <p className="danger">{issue}</p>}
        <p className="muted">
          All pages using this block will display the saved content. Each change stays in the source page’s
          history.
        </p>
      </Modal>
    </EditingMirror.Provider>
  )
}
function FormulaBlock({ value, update }: { value: string; update: (v: string) => void }) {
  const [editing, set] = useState(!value)
  const html = katex.renderToString(value, {
    displayMode: true,
    throwOnError: false,
    trust: false,
    strict: 'ignore',
    maxExpand: 300,
    maxSize: 12,
  })
  return (
    <div className="equation" contentEditable={false}>
      {editing ? (
        <Input
          autoFocus
          value={value}
          placeholder="Write a TeX equation"
          onCommit={(v) => {
            update(v)
            set(false)
          }}
        />
      ) : (
        <button onClick={() => set(true)} dangerouslySetInnerHTML={{ __html: html }} />
      )}
    </div>
  )
}
const callout = createReactBlockSpec(
  { type: 'callout', propSchema: { ...defaultProps, icon: { default: '💡' } }, content: 'inline' },
  {
    render: ({ block, contentRef }) => (
      <div className="callout">
        <span contentEditable={false}>{block.props.icon}</span>
        <div ref={contentRef} />
      </div>
    ),
  },
)()
const linkedDatabase = createReactBlockSpec(
  {
    type: 'linkedDatabase',
    propSchema: { page: { default: '' }, view: { default: '' }, title: { default: '' } },
    content: 'none',
  },
  {
    render: ({ block }) => <Linked id={block.props.page} view={block.props.view} />,
  },
)()
const syncedPage = createReactBlockSpec(
  { type: 'syncedPage', propSchema: { page: { default: '' }, title: { default: '' } }, content: 'none' },
  {
    render: ({ block }) => <Synced id={block.props.page} />,
  },
)()
const pageLink = createReactBlockSpec(
  { type: 'pageLink', propSchema: { page: { default: '' }, title: { default: '' } }, content: 'none' },
  {
    render: ({ block }) => (
      <div className="inline-page" contentEditable={false}>
        <PageLink id={block.props.page} />
      </div>
    ),
  },
)()
const toc = createReactBlockSpec(
  { type: 'toc', propSchema: {}, content: 'none' },
  { render: () => <Outline /> },
)()
const equation = createReactBlockSpec(
  { type: 'equation', propSchema: { tex: { default: '' } }, content: 'none' },
  {
    render: ({ block, editor }) => (
      <FormulaBlock value={block.props.tex} update={(tex) => editor.updateBlock(block, { props: { tex } })} />
    ),
  },
)()
function TemplateButton({ id }: { id: string }) {
  const { byId, nav, doc, refresh } = useApp()
  return (
    <Btn
      className="border"
      icon={Plus}
      onClick={async () => {
        const p = await run('duplicate', { id, parent: doc?.id || null, title: byId.get(id)?.title })
        await refresh()
        await nav(p.id)
      }}
    >
      {'New ' + (byId.get(id)?.title || 'page')}
    </Btn>
  )
}
import { PageAction } from './Actions'
const button = createReactBlockSpec(
  {
    type: 'button',
    propSchema: { page: { default: '' }, recipe: { default: '' }, title: { default: '' } },
    content: 'none',
  },
  {
    render: ({ block, editor }) =>
      block.props.recipe ? (
        <PageAction
          id={block.id}
          recipe={block.props.recipe}
          save={(recipe, title) => editor.updateBlock(block, { props: { recipe, title } })}
        />
      ) : (
        <TemplateButton id={block.props.page} />
      ),
  },
)()
const nestedColumns = createReactBlockSpec(
  { type: 'nestedColumns', propSchema: {}, content: 'none' },
  { render: () => <span contentEditable={false} /> },
)()
function StarterAction({ action, url }: { action: string; url: string }) {
  const { act } = useApp()
  const targets: Record<string, string> = {
    guide: 'Using Codex with Folio',
    templates: 'Browse local templates',
    export: 'Export a copy',
  }
  return (
    <div className="starter-action" contentEditable={false}>
      {Object.hasOwn(targets, action) && (
        <Btn className="border" onClick={() => act(action)}>
          {targets[action]}
        </Btn>
      )}
      <a href={url}>
        Original in Notion <ExternalLink size={12} />
      </a>
    </div>
  )
}
const starterAction = createReactBlockSpec(
  { type: 'starterAction', propSchema: { action: { default: '' }, url: { default: '' } }, content: 'none' },
  { render: ({ block }) => <StarterAction {...block.props} /> },
)()
export const schema = withMultiColumn(
  BlockNoteSchema.create({
    blockSpecs: {
      ...defaultBlockSpecs,
      callout,
      linkedDatabase,
      syncedPage,
      pageLink,
      toc,
      equation,
      button,
      nestedColumns,
      starterAction,
      tabGroup,
      tabPanel,
    },
  }),
)
const dictionary = {
  ...en,
  multi_column: locales.en,
  placeholders: { ...en.placeholders, default: 'Write something, or type ‘/’ for commands' },
}
function RichEditor({ p }: { p: Page }) {
  const app = useApp(),
    refs = useRef(app)
  refs.current = app
  const editor = useCreateBlockNote(
    {
      schema,
      initialContent: p.blocks.length ? (p.blocks as any) : undefined,
      uploadFile: upload,
      links: { isValidLink: isLink, onClick: () => true },
      dictionary,
      dropCursor: multiColumnDropCursor,
    },
    [p.id],
  )
  const insertDate = useCallback(
    (v: DateMark) => {
      editor.focus()
      editor.insertInlineContent([{ type: 'link', href: dateHref(v), content: dateTitle(v) }, ' '])
    },
    [editor],
  )
  const pickDate = useCallback(
    (notify = false, day?: string) => {
      refs.current.overlay({ type: 'dateMention', detail: { notify, page: p.id, day, insert: insertDate } })
    },
    [insertDate, p.id],
  )
  const slash = useCallback(
    async (query: string) => {
      const insert = (type: string, props?: any) =>
        insertOrUpdateBlockForSlashMenu(editor, { type, props } as any)
      const pick = (type: 'linkedDatabase' | 'syncedPage' | 'button') => {
        refs.current.choose({
          type: 'picker',
          title:
            type === 'linkedDatabase'
              ? 'Link a database'
              : type === 'button'
                ? 'Choose a template'
                : 'Choose a page',
          filter: (r) =>
            r.id !== p.id &&
            (type === 'linkedDatabase'
              ? !!r.db
              : type === 'button'
                ? !!r.template && !r.db && r.kind !== 'row'
                : !r.db),
          select: (id) => {
            editor.focus()
            insert(type, { page: id, title: refs.current.byId.get(id)?.title })
          },
        })
      }
      const extra: DefaultReactSuggestionItem[] = [
        {
          title: 'Date or reminder',
          aliases: ['date', 'reminder', 'calendar', 'when'],
          icon: <CalendarDays size={19} />,
          onItemClick: () => pickDate(query.toLowerCase().startsWith('remind')),
        },
        {
          title: 'Use AI skill',
          aliases: ['skill', 'prompt', 'glimmer', 'writing'],
          icon: <Sparkles size={19} />,
          onItemClick: () => {
            void refs.current.act('skills')
          },
        },
        {
          title: 'Tabs',
          aliases: ['tabs', 'section', 'panels'],
          icon: <PanelsTopLeft size={19} />,
          onItemClick: () => {
            insertOrUpdateBlockForSlashMenu(editor, newTabs() as any)
          },
        },
        {
          title: 'Callout',
          aliases: ['note', 'tip', 'notice'],
          icon: <Lightbulb size={19} />,
          onItemClick: () => {
            insert('callout')
          },
        },
        {
          title: 'File folder',
          aliases: ['folder', 'files'],
          icon: <FolderPlus size={19} />,
          onItemClick: () => refs.current.overlay({ type: 'newFolder', id: p.id }),
        },
        {
          title: 'Subpage',
          aliases: ['page', 'child'],
          icon: <FilePlus2 size={19} />,
          onItemClick: () => {
            void refs.current.create({ parent: p.id })
          },
        },
        {
          title: 'Inline database',
          aliases: ['database', 'table view'],
          icon: <Database size={19} />,
          onItemClick: async () => {
            const next = await refs.current.create(
              { kind: 'database', title: 'New database', parent: p.id },
              false,
            )
            insert('linkedDatabase', { page: next.id, title: next.title })
          },
        },
        {
          title: 'Linked database',
          aliases: ['view', 'linked view'],
          icon: <Link2 size={19} />,
          onItemClick: () => pick('linkedDatabase'),
        },
        {
          title: 'New synced block',
          aliases: ['sync', 'shared'],
          icon: <Repeat size={19} />,
          onItemClick: async () => {
            const next = await refs.current.create({ title: 'Synced block', icon: '🔁', parent: p.id }, false)
            insert('syncedPage', { page: next.id, title: next.title })
          },
        },
        {
          title: 'Sync an existing page',
          aliases: ['sync', 'embed', 'synced block'],
          icon: <Repeat size={19} />,
          onItemClick: () => pick('syncedPage'),
        },
        {
          title: 'Table of contents',
          aliases: ['toc', 'outline'],
          icon: <TableOfContents size={19} />,
          onItemClick: () => {
            insert('toc')
          },
        },
        {
          title: 'Equation',
          aliases: ['math', 'tex'],
          icon: <Sigma size={19} />,
          onItemClick: () => {
            insert('equation')
          },
        },
        {
          title: 'Action button',
          aliases: ['automation', 'workflow', 'button'],
          icon: <MousePointer2 size={19} />,
          onItemClick: () => insert('button', { recipe: '{}', title: 'Action button' }),
        },
        {
          title: 'Template button',
          aliases: ['button'],
          icon: <MousePointer2 size={19} />,
          onItemClick: () => pick('button'),
        },
        {
          title: 'Ask Glimmer',
          aliases: ['ai', 'write'],
          icon: <Sparkles size={19} />,
          onItemClick: () => refs.current.setPanel('ai'),
        },
      ]
      const available = p.db
        ? extra.filter(
            (x) =>
              ![
                'Subpage',
                'File folder',
                'Inline database',
                'Action button',
                'Template button',
                'New synced block',
              ].includes(x.title),
          )
        : extra
      return filterSuggestionItems(
        [
          ...getDefaultReactSlashMenuItems(editor),
          ...getMultiColumnSlashMenuItems(editor),
          ...available.map((item) => ({ ...item, group: 'Folio' })),
        ],
        query,
      )
    },
    [editor, p.id],
  )
  const mentions = useCallback(
    async (query: string) => {
      const lower = query.toLowerCase()
      const dates: DefaultReactSuggestionItem[] = dateOptions(lower).map(({ day, name }) => ({
        title: name,
        subtext: day,
        icon: <CalendarDays size={17} />,
        group: 'Dates',
        onItemClick: () => insertDate({ day }),
      }))
      if (!lower || 'date'.startsWith(lower) || 'reminder'.startsWith(lower) || lower.startsWith('remind ')) {
        const withAlarm = lower.startsWith('rem')
        const match = withAlarm ? dateOptions(lower.replace(/^remind(?:er)?\s*/, '')).at(0)?.day : undefined
        dates.push({
          title: withAlarm ? 'Set a reminder' : 'Choose a date',
          icon: <CalendarDays size={17} />,
          group: 'Dates',
          onItemClick: () => pickDate(withAlarm, match),
        })
      }
      const links = refs.current.pages
        .filter((page) => page.id !== p.id && page.title.toLowerCase().includes(lower))
        .sort(
          (a, b) =>
            Number(b.title.toLowerCase().startsWith(lower)) - Number(a.title.toLowerCase().startsWith(lower)),
        )
        .slice(0, 18)
        .map((page) => ({
          title: page.title || 'Untitled',
          icon: <IconOf p={page} />,
          group: 'Link to a page',
          onItemClick: () => {
            editor.insertInlineContent([
              { type: 'link', href: pageUrl(page.id), content: page.title || 'Untitled' },
              ' ',
            ])
          },
        }))
      return [...dates, ...links]
    },
    [editor, p.id, insertDate, pickDate],
  )
  useEffect(() => {
    const focus = () => {
      if (refs.current.doc?.id === p.id) editor.focus()
    }
    const append = (e: Event) => {
      if (refs.current.doc?.id !== p.id) return
      const blocks = (e as CustomEvent).detail
      if (blocks?.length) editor.insertBlocks(blocks, editor.document.at(-1)!, 'after')
    }
    window.addEventListener('focus-body', focus)
    window.addEventListener('append-blocks', append)
    return () => {
      window.removeEventListener('focus-body', focus)
      window.removeEventListener('append-blocks', append)
    }
  }, [editor])
  return (
    <div
      className="rich-editor"
      onContextMenu={(e) => {
        const block = (e.target as Element).closest<HTMLElement>('[data-id]')?.dataset.id
        if (!block || e.defaultPrevented) return
        e.preventDefault()
        void app.flush().then(() => run('blockMenu', { id: p.id, block, locked: p.locked }))
      }}
    >
      <BlockNoteView
        editor={editor}
        theme={app.theme}
        editable={!p.locked}
        slashMenu={false}
        onChange={() => {
          if (refs.current.doc?.id === p.id) app.draft({ blocks: editor.document as Block[] })
        }}
      >
        {!p.locked && (
          <>
            <SuggestionMenuController triggerCharacter="/" getItems={slash} />
            <SuggestionMenuController triggerCharacter="@" getItems={mentions} />
          </>
        )}
      </BlockNoteView>
      <AnnotationRail p={p} />
    </div>
  )
}
export function PageEditor({ p }: { p: Page }) {
  const { index, pages, act, draft, create, setPanel, focusTitle } = useApp()
  const title = useRef<HTMLTextAreaElement>(null)
  const [links, link] = useState<Summary[]>([])
  const children = pages.filter((x) => x.parent === p.id && x.kind !== 'row')
  const linked = new Set<string>()
  walkBlocks(p.blocks, (b) => {
    if (b.props?.page) linked.add(b.props.page)
  })
  const comments = index.comments.filter((c) => c.page === p.id && !c.resolved && !c.parent)
  const [show, expand] = useState(false)
  const [description, setDescription] = useState(!!p.blocks.length)
  const [wikiTab, showWikiTab] = useState<WikiTab>('home')
  const showDirectory = p.review?.wiki && wikiTab !== 'home'
  useEffect(() => {
    void run('backlinks', { id: p.id }).then(link)
  }, [p.id, index.serial])
  useLayoutEffect(() => {
    const t = title.current
    if (t) {
      t.style.height = '0px'
      t.style.height = t.scrollHeight + 'px'
    }
    if (focusTitle.current) {
      t?.focus()
      focusTitle.current = false
    }
  }, [p.title, p.wide, p.font])
  useEffect(() => {
    const t = title.current
    if (!t) return
    const obs = new ResizeObserver(() => {
      t.style.height = '0'
      t.style.height = t.scrollHeight + 'px'
    })
    obs.observe(t.parentElement!)
    return () => obs.disconnect()
  }, [])
  return (
    <article
      data-id={p.id}
      className={
        'page-sheet ' +
        p.font +
        (p.wide ? ' wide' : '') +
        (p.small ? ' small-text' : '') +
        (p.cover ? ' covered' : '') +
        (p.db ? ' is-db' : '')
      }
    >
      {p.cover && <PageCover p={p} />}
      <div className="sheet-inner">
        {!!p.icon && (
          <button className="big-icon" disabled={p.locked} title="Change icon" onClick={() => act('icon')}>
            <IconOf p={p} size={65} />
          </button>
        )}
        {!p.locked && (
          <div className="title-actions">
            {!p.icon && (
              <Btn icon={Smile} size={14} onClick={() => act('icon')}>
                Add icon
              </Btn>
            )}
            {!p.cover && (
              <Btn icon={Image} size={14} onClick={() => act('cover')}>
                Add cover
              </Btn>
            )}
            {p.db && !description && (
              <Btn
                icon={FileText}
                size={14}
                onClick={() => {
                  setDescription(true)
                  requestAnimationFrame(() => window.dispatchEvent(new Event('focus-body')))
                }}
              >
                Add description
              </Btn>
            )}
            {!p.review && (
              <Btn icon={BadgeCheck} size={14} onClick={() => act('review')}>
                Verify
              </Btn>
            )}
            <Btn icon={MessageSquare} size={14} onClick={() => act('comments')}>
              Add comment
            </Btn>
          </div>
        )}
        <textarea
          rows={1}
          spellCheck={false}
          ref={title}
          className="page-title"
          aria-label="Page title"
          disabled={p.locked}
          value={p.title}
          placeholder="Untitled"
          onChange={(e) => draft({ title: e.target.value.replaceAll('\n', ' ') })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              if (!p.db) window.dispatchEvent(new Event('focus-body'))
              else e.currentTarget.blur()
            }
          }}
        />
        <WikiHeader p={p} tab={wikiTab} select={showWikiTab} />
        {p.skill && (
          <Btn className="skill-marker" icon={Sparkles} size={14} onClick={() => act('skillSettings')}>
            {p.skill.enabled ? 'Writing skill' : 'Skill disabled'}
          </Btn>
        )}
        {showDirectory && <ReviewTable root={p.id} key={wikiTab} tab={wikiTab} />}
        <div className="page-material" hidden={!!showDirectory}>
          <div className="backlinks">
            {!!links.length && (
              <Btn icon={Link} size={13} onClick={() => expand(!show)}>
                {links.length} backlink{links.length === 1 ? '' : 's'}{' '}
                {show ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              </Btn>
            )}
            <PageFiles p={p} />
            {p.titleLinks?.map(({ url, label }, i) => (
              <a className="title-link" href={url} key={i}>
                <ExternalLink size={13} />
                {label}
              </a>
            ))}
            {show && (
              <div className="backlink-items">
                {links.map((l) => (
                  <PageLink key={l.id} id={l.id} />
                ))}
              </div>
            )}
          </div>
          {p.template && <TemplateBar p={p} />}
          {p.reminder && (
            <Btn className="reminder" icon={CalendarDays} onClick={() => act('reminder')}>
              {new Date(p.reminder).toLocaleString('en-GB')}
            </Btn>
          )}
          {!!comments.length && (
            <button className="comments-line" onClick={() => setPanel('comments')}>
              <MessageSquare size={14} />
              {comments.length} open comment{comments.length !== 1 ? 's' : ''}
            </button>
          )}
          {p.kind === 'row' && !p.template && <TaskDetails key={p.id} row={p} />}
          {!p.db && <PageProperties p={p} />}
          {!p.template && (p.kind === 'meeting' || p.kind === 'event' || p.meeting) && <MeetingStrip p={p} />}
          {p.db ? (
            <>
              {(description || !!p.blocks.length) && (
                <div className="db-description">
                  <RichEditor p={p} />
                </div>
              )}
              <DatabaseView db={p} />
            </>
          ) : (
            <>
              {p.folder ? (
                <FolderPage p={p}>
                  <RichEditor p={p} />
                </FolderPage>
              ) : (
                <RichEditor p={p} />
              )}
              {!p.folder && emptyRow(p) && !p.locked && !children.length && (
                <div className="blank-actions">
                  {p.kind === 'row' ? (
                    <FillRow p={p} />
                  ) : (
                    <Btn icon={LayoutTemplate} onClick={() => act('templates')}>
                      Use a template
                    </Btn>
                  )}
                  <Btn icon={FilePlus2} onClick={() => create({ parent: p.id })}>
                    Add subpage
                  </Btn>
                  <Btn icon={Sparkles} onClick={() => setPanel('ai')}>
                    Write with Glimmer
                  </Btn>
                </div>
              )}
              {!!children.filter((c) => !linked.has(c.id) && !(c.folder && p.folder)).length && (
                <div className="subpages">
                  {children
                    .filter((c) => !linked.has(c.id) && !(c.folder && p.folder))
                    .map((c) => (
                      <PageLink key={c.id} id={c.id} />
                    ))}
                </div>
              )}
              <button
                hidden={p.folder}
                className="body-pad"
                aria-label="Continue writing"
                disabled={p.locked}
                onClick={() => window.dispatchEvent(new Event('focus-body'))}
              />
            </>
          )}
        </div>
      </div>
    </article>
  )
}
