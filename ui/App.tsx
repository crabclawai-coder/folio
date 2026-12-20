import { Replace } from './Replace'
import { MeetingRecorder } from './Recorder'
import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { createRoot } from 'react-dom/client'
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Maximize2,
  PanelRight,
  RectangleHorizontal,
  Ellipsis,
  Home,
  Lock,
  MessageSquare,
  PanelLeft,
  Plus,
  Sparkles,
  Star,
  X,
} from 'lucide-react'
import {
  defaultPrefs,
  today,
  isLocalFile,
  newDatabase,
  pageUrl,
  linkedUrl,
  blockInLink,
  sourceView,
  uid,
  type Index,
  type Page,
  type PageInput,
  type Patch,
  type Preferences,
} from '../core/types'
import {
  AppContext,
  Btn,
  IconOf,
  Modal,
  Pop,
  navName,
  pathFor,
  run,
  type Context,
  type Overlay,
  type Panel,
} from './common'
import { revealBlock } from './BlockTabs'
import { selectionBlock } from './Annotations'
import { Sidebar, PageMenu } from './Sidebar'
import { Dashboard } from './Dashboard'
import { PageEditor } from './Editor'
import { FilePreview, openDocument } from './Files'
import { Overlays, SidePanel } from './Panels'
import '@blocknote/mantine/style.css'
import './style.css'

const merge = (doc: Page, patch: Patch): Page => ({
  ...doc,
  ...patch,
  props: { ...doc.props, ...patch.props },
})
const mergePatch = (a: Patch, b: Patch): Patch => ({
  ...a,
  ...b,
  ...(a.props || b.props ? { props: { ...a.props, ...b.props } } : {}),
})
const empty: Index = { prefs: defaultPrefs(), serial: -1, path: '', pages: [], comments: [], ai: false }
type Tab = { stack: string[]; i: number; key: string }
type Peek = { background: Page; epoch: number; rows: string[]; mode: 'centre' | 'side' }
const fresh = (id = 'home'): Tab => ({ stack: [id], i: 0, key: uid() })
const message = (e: any) => String(e?.message || e)
class ErrorBoundary extends React.Component<
  { children: React.ReactNode; onHome: () => void },
  { error: string }
> {
  state = { error: '' }
  static getDerivedStateFromError(e: Error) {
    return { error: e.message }
  }
  render() {
    return this.state.error ? (
      <section className="empty">
        <AlertCircle />
        <h3>This page could not be displayed</h3>
        <p>{this.state.error}</p>
        <Btn className="primary" onClick={this.props.onHome}>
          Back to Home
        </Btn>
      </section>
    ) : (
      this.props.children
    )
  }
}
function App() {
  const [index, setIndex] = useState<Index>(empty),
    idx = useRef(index)
  const [tabs, setTabs] = useState<Tab[]>([fresh()]),
    [tab, setTab] = useState(0)
  const current = tabs[tab],
    where = current.stack[current.i]
  const [doc, setDoc] = useState<Page | null>(null),
    live = useRef<Page | null>(null)
  const [preview, setPreview] = useState<Peek | null>(null)
  const previewBusy = useRef(false)
  const focusPeek = useCallback((node: HTMLDivElement | null) => {
    if (node) node.focus({ preventScroll: true })
  }, [])
  const [skill, pickSkill] = useState<import('../core/skills').SkillPick>()
  useEffect(() => {
    pickSkill(undefined)
  }, [doc?.id])
  const [modal, overlay] = useState<Overlay | null>(null),
    [panel, setPanel] = useState<Panel>(null)
  useEffect(() => {
    if (panel !== 'ai') pickSkill(undefined)
  }, [panel])
  const [sidebar, toggle] = useState(true),
    [dark, setDark] = useState(matchMedia('(prefers-color-scheme: dark)').matches)
  const [epoch, setEpoch] = useState(0),
    [dirty, setDirty] = useState(false),
    [issue, setIssue] = useState('')
  const [replace, showReplace] = useState<{ id: string; initial: string }>()
  const [find, setFind] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ s: string; undo?: () => void } | null>(null)
  const timer = useRef<number>(0),
    noticeTimer = useRef<number>(0),
    quote = useRef(''),
    quoteBlock = useRef(''),
    focusTitle = useRef(false)
  const pending = useRef<Patch>({}),
    saving = useRef<Promise<void> | null>(null),
    conflict = useRef('')
  const [fatal, setFatal] = useState('')
  const theme = index.prefs.theme === 'system' ? (dark ? 'dark' : 'light') : index.prefs.theme
  const pages = useMemo(() => index.pages.filter((p) => !p.trashed), [index.pages])
  const byId = useMemo(() => new Map(index.pages.map((p) => [p.id, p])), [index.pages])
  const toast = useCallback((s: string, undo?: () => void) => {
    clearTimeout(noticeTimer.current)
    setNotice({ s, undo })
    noticeTimer.current = window.setTimeout(() => setNotice(null), undo ? 7500 : 4400)
  }, [])
  const reflect = (p: Page | null) => {
    live.current = p
    setDoc(p)
  }
  const refresh = useCallback(async () => {
    const data = await run<Index>('index')
    if (data.serial < idx.current.serial) return
    idx.current = data
    setIndex(data)
  }, [])
  const prefs = useCallback(async (a: Partial<Preferences>, visit?: { id: string; preview?: boolean }) => {
    const updated = visit ? await run<Preferences>('visit', visit) : await run<Preferences>('settings', a)
    idx.current = { ...idx.current, prefs: updated }
    setIndex((prev) => ({ ...prev, prefs: updated }))
  }, [])
  const reload = useCallback(async () => {
    const p = live.current
    clearTimeout(timer.current)
    pending.current = {}
    conflict.current = ''
    setIssue('')
    setDirty(false)
    if (p) {
      reflect(await run('get', { id: p.id }))
      setEpoch((i) => i + 1)
    }
    await refresh()
  }, [refresh])
  const flush = useCallback(async (): Promise<void> => {
    clearTimeout(timer.current)
    if (conflict.current) throw Error(conflict.current)
    if (saving.current) {
      await saving.current
      if (Object.keys(pending.current).length) await flush()
      return
    }
    const task = async () => {
      while (live.current && Object.keys(pending.current).length) {
        const p = live.current,
          patch = pending.current
        pending.current = {}
        try {
          const saved = await run<Page>('update', { id: p.id, patch, rev: p.rev })
          if (live.current?.id === saved.id) reflect(merge(saved, pending.current))
        } catch (e) {
          pending.current = mergePatch(patch, pending.current)
          conflict.current = message(e)
          setIssue(message(e))
          throw e
        }
      }
      setDirty(false)
      await refresh()
    }
    if (!Object.keys(pending.current).length) return
    saving.current = task()
    try {
      await saving.current
    } finally {
      saving.current = null
    }
  }, [refresh])
  const draft = useCallback(
    (patch: Patch) => {
      if (!live.current) return
      pending.current = mergePatch(pending.current, patch)
      reflect(merge(live.current, patch))
      setDirty(true)
      clearTimeout(timer.current)
      timer.current = window.setTimeout(() => {
        void flush().catch(() => {})
      }, 440)
    },
    [flush],
  )
  async function update(id: string, patch: Patch, rev?: number): Promise<Page> {
    if (live.current?.id === id) {
      if (rev !== undefined && rev !== live.current.rev)
        throw Error('This page has changed. Reopen the editor.')
      draft(patch)
      await flush()
      return live.current!
    }
    const saved = await run<Page>('update', {
      id,
      patch,
      rev: rev ?? idx.current.pages.find((p) => p.id === id)?.rev,
    })
    await refresh()
    return saved
  }
  const go = async (id: string, nextTabs: Tab[], next: number) => {
    await flush()
    const anchor = blockInLink(id)
    let p: Page | null = null
    if (!navName[id]) {
      p = await run<Page>('get', { id })
      if (p.trashed) {
        toast('This page is in the bin')
        return
      }
      const view = sourceView(id, p.db)
      if (view) {
        sessionStorage.setItem('view.' + p.id, view)
        localStorage.setItem('view.' + p.id, view)
      }
      if (id !== p.id) {
        id = p.id
        nextTabs = nextTabs.map((t, i) =>
          i === next ? { ...t, stack: t.stack.map((v, j) => (j === t.i ? id : v)) } : t,
        )
      }
    }
    showReplace(undefined)
    if (find !== null) {
      setFind(null)
      await run('find', { query: '' })
    }
    overlay(null)
    setPreview(null)
    if (panel !== 'ai') setPanel(null)
    quote.current = ''
    quoteBlock.current = ''
    reflect(p)
    setTabs(nextTabs)
    setTab(next)
    setEpoch((i) => i + 1)
    document.querySelector('.scroll-area')?.scrollTo(0, 0)
    if (p) {
      await prefs({}, { id })
      if (anchor) {
        const pageId = p.id
        const locate = (tries: number) => {
          if (live.current?.id !== pageId) return
          const target = document.querySelector<HTMLElement>(
            '.page-sheet :is(.rich-editor [data-id],.folder-file)[data-id="' + CSS.escape(anchor) + '"]',
          )
          if (!target) {
            if (tries > 0) window.setTimeout(() => locate(tries - 1), 70)
            else toast('That block could not be found. Opened the page instead.')
            return
          }
          revealBlock(target)
          target.classList.add('linked-highlight')
          window.setTimeout(() => target.classList.remove('linked-highlight'), 2400)
        }
        requestAnimationFrame(() => locate(14))
      }
    }
  }
  async function peek(id: string, rows: string[], mode: 'page' | 'side' | 'centre' = 'page') {
    if (mode === 'page' || !(preview?.background ?? live.current)?.db) return nav(id)
    if (previewBusy.current) return
    previewBusy.current = true
    try {
      await flush()
      const background = preview?.background ?? live.current
      const page = await run<Page>('get', { id })
      if (!background?.db || page.parent !== background.id || page.kind !== 'row') return nav(id)
      overlay(null)
      if (panel !== 'ai') setPanel(null)
      quote.current = ''
      quoteBlock.current = ''
      await prefs({}, { id, preview: true })
      setPreview({ background, epoch: preview?.epoch ?? epoch, rows, mode })
      reflect(page)
    } finally {
      previewBusy.current = false
    }
  }
  async function closePeek() {
    if (!preview || previewBusy.current) return
    previewBusy.current = true
    try {
      await flush()
      const db = await run<Page>('get', { id: preview.background.id })
      setPreview(null)
      setPanel(null)
      overlay(null)
      reflect(db)
      quote.current = ''
      quoteBlock.current = ''
      setEpoch(db.rev === preview.background.rev ? preview.epoch : epoch + 1)
    } finally {
      previewBusy.current = false
    }
  }
  async function nav(id: string, newTab: boolean | 'window' = false): Promise<void> {
    if (newTab === 'window') {
      await flush()
      await run('newWindow', { id })
      return
    }
    if (newTab) return go(id, [...tabs, fresh(id)], tabs.length)
    const targetBlock = blockInLink(id)
    if (targetBlock && live.current && id === linkedUrl(live.current.id, undefined, targetBlock)) {
      const target = document.querySelector<HTMLElement>(
        'article[data-id="' +
          CSS.escape(live.current.id) +
          '"] :is(.rich-editor [data-id],.folder-file)[data-id="' +
          CSS.escape(targetBlock) +
          '"]',
      )
      if (target) {
        overlay(null)
        revealBlock(target, true)
        target.classList.add('linked-highlight')
        window.setTimeout(() => target.classList.remove('linked-highlight'), 2400)
        return
      }
    }
    if (preview && where === id) return closePeek()
    const t = { ...current, stack: [...current.stack.slice(0, current.i + 1), id], i: current.i + 1 }
    if (where === id) {
      overlay(null)
      return
    }
    return go(
      id,
      tabs.map((x, i) => (i === tab ? t : x)),
      tab,
    )
  }
  async function travel(delta: number) {
    if (preview && delta < 0) return closePeek()
    const i = current.i + delta,
      id = current.stack[i]
    if (id)
      await go(
        id,
        tabs.map((x, j) => (j === tab ? { ...current, i } : x)),
        tab,
      )
  }
  async function closeTab(at: number) {
    if (tabs.length === 1) return run('close')
    const next = tabs.filter((_, i) => i !== at),
      n = tab === at ? Math.min(at, next.length - 1) : tab > at ? tab - 1 : tab
    if (tab === at) await go(next[n].stack[next[n].i], next, n)
    else {
      setTabs(next)
      setTab(n)
    }
  }
  async function create(a: PageInput = {}, open = true) {
    await flush()
    const p = await run<Page>('create', a)
    if (a.parent && !idx.current.prefs.expanded.includes(a.parent) && p.kind !== 'row')
      await prefs({ expanded: [...idx.current.prefs.expanded, a.parent] })
    await refresh()
    if (open) {
      focusTitle.current = !p.title
      await nav(p.id)
    }
    return p
  }
  const choose = (o: Overlay) => overlay({ ...o, type: 'picker' })
  const act = async (name: string, id?: string) => {
    const key = id || live.current?.id
    const p = key ? idx.current.pages.find((p) => p.id === key) : undefined
    switch (name) {
      case 'home':
        return nav('home')
      case 'new':
        await create()
        break
      case 'database':
        await create({ kind: 'database', db: newDatabase() })
        break
      case 'tab':
        return nav('home', true)
      case 'window':
        return nav(id || 'home', 'window')
      case 'linkedTab':
        if (id) return nav(id, true)
        break
      case 'closeTab':
        if (preview) return closePeek()
        return closeTab(tab)
      case 'back':
        return travel(-1)
      case 'forward':
        return travel(1)
      case 'sidebar':
        toggle((s) => !s)
        break
      case 'focusComment':
      case 'newComment': {
        if (!live.current) break
        if (name === 'focusComment') {
          quote.current = ''
          quoteBlock.current = ''
        }
        if (name === 'newComment' && id && quoteBlock.current !== id) {
          quote.current = ''
          quoteBlock.current = id
        }
        setPanel('comments')
        requestAnimationFrame(() =>
          window.dispatchEvent(
            new CustomEvent('folio-thread', { detail: name === 'focusComment' ? id : '' }),
          ),
        )
        break
      }
      case 'comments':
      case 'history':
      case 'ai':
      case 'outline':
        setPanel(panel === name ? null : name)
        break
      case 'reviewClip':
      case 'clipboardClip':
      case 'pendingClips':
      case 'clipSetup': {
        if (modal) {
          toast('Close the current dialogue first. Web clips are in the File menu.')
          break
        }
        await flush()
        overlay({ type: name, id })
        break
      }
      case 'replace':
        if (!live.current || live.current.locked || modal) {
          toast('Open an unlocked page first.')
          break
        }
        await flush()
        showReplace({
          id: live.current.id,
          initial: find || window.getSelection()?.toString().slice(0, 1024) || '',
        })
        setFind(null)
        await run('find', { query: '' })
        break
      case 'find':
        window.dispatchEvent(new Event('folio-show-all'))
        setFind('')
        break
      case 'search':
      case 'updates':
      case 'settings':
      case 'shortcuts':
      case 'cover':
      case 'icon':
      case 'templates':
      case 'export':
      case 'skills':
      case 'skillSettings':
      case 'review':
      case 'newFolder':
      case 'reminder':
      case 'newEvent':
      case 'newMeeting':
        await flush()
        overlay({ type: name, id: key })
        break
      case 'guide':
        return nav('guide')
      case 'block-link': {
        const anchor = window.getSelection()?.anchorNode
        const target = (anchor instanceof Element ? anchor : anchor?.parentElement)?.closest<HTMLElement>(
          '.page-sheet .rich-editor [data-id]',
        )
        if (!target?.dataset.id || !key) {
          toast('Place the cursor in a block first')
          break
        }
        await flush()
        await run('copy', { text: linkedUrl(key, undefined, target.dataset.id) })
        toast('Block link copied')
        break
      }
      case 'block-copied':
        toast('Block link copied')
        break
      case 'link':
        if (key) {
          await run('copy', { text: pageUrl(key) })
          toast('Page link copied')
        }
        break
      case 'markdown':
        if (key) {
          await flush()
          await run('copyPage', { id: key })
          toast('Copied as Markdown')
        }
        break
      case 'lock':
        if (p) await update(p.id, { locked: !p.locked })
        break
      case 'favourite':
        if (p) await update(p.id, { favourite: !p.favourite })
        break
      case 'duplicate':
        if (p) {
          await flush()
          const copy = await run<Page>('duplicate', { id: p.id })
          await refresh()
          await nav(copy.id)
        }
        break
      case 'move':
        if (p)
          choose({
            type: 'picker',
            title: 'Move to',
            filter: (r) => r.id !== p.id && !r.db && !r.locked,
            select: async (parent) => {
              await update(p.id, { parent: parent || null })
              toast('Page moved')
            },
            detail: { root: true },
          })
        break
      case 'trash':
      case 'restore':
        if (p) {
          await flush()
          await run('trash', { id: p.id, restore: name === 'restore' })
          await refresh()
          if (name === 'trash') {
            if (live.current && idx.current.pages.find((x) => x.id === live.current!.id)?.trashed)
              await nav(p.parent || 'home')
            toast('Moved to bin', async () => {
              await run('trash', { id: p.id, restore: true })
              await refresh()
            })
          } else toast('Page restored')
        }
        break
      case 'import': {
        await flush()
        const result = await run('import')
        if (result) {
          await refresh()
          if (result.id) await nav(result.id)
          toast('Imported ' + result.count + ' pages and ' + result.files + ' files')
        }
        break
      }
      case 'external':
        if (id) await run('external', { href: id })
        break
      case 'print':
        await flush()
        await run('print')
        break
      case 'beforeClose':
        if (document.body.hasAttribute('data-recording')) {
          await run('cancelClose', { token: id })
          toast('Save or discard the recording before closing Folio.')
          break
        }
        document.body.inert = true
        try {
          await flush()
          await run('allowClose', { token: id })
        } catch {
          document.body.inert = false
          await run('cancelClose', { token: id })
        }
        break
      case 'closeAborted':
        document.body.inert = false
        break
      case 'open':
        if (id) await nav(id)
        break
    }
  }
  const action = useRef(act)
  action.current = act
  useEffect(() => {
    const mode = matchMedia('(prefers-color-scheme: dark)')
    const handle = () => setDark(mode.matches)
    mode.addEventListener('change', handle)
    const stop = window.folio.receive((name, id) => {
      if (name === 'updateProgress' || name === 'macSamples' || name === 'audioStopped') return
      void action.current(name, id).catch((e) => toast(message(e)))
    })
    const errors = (ev: PromiseRejectionEvent) => {
      ev.preventDefault()
      if (!conflict.current) toast(message(ev.reason))
    }
    window.addEventListener('unhandledrejection', errors)
    ;(async () => {
      await refresh()
      const url = await run('ready')
      if (url?.startsWith('folio://clip/')) {
        overlay({ type: 'reviewClip', id: url.slice('folio://clip/'.length) })
        return
      }
      const target =
        url || (idx.current.prefs.start === 'last' ? idx.current.prefs.last : idx.current.prefs.start)
      if (
        target &&
        target !== 'home' &&
        (url || navName[target] || idx.current.pages.some((p) => p.id === target && !p.trashed))
      ) {
        try {
          await go(target, [fresh(target)], 0)
        } catch (e) {
          toast(message(e))
        }
      }
    })().catch((e) => setFatal(message(e)))
    let busy = false
    let day = today()
    const poll = window.setInterval(async () => {
      if (busy || saving.current || conflict.current) return
      busy = true
      try {
        {
          const localDay = today()
          if (day !== localDay || (await run('serial')) !== idx.current.serial) await refresh()
          day = localDay
          const p = live.current
          if (p && !saving.current && !Object.keys(pending.current).length) {
            const remote = idx.current.pages.find((r) => r.id === p.id)
            if (remote && remote.rev !== p.rev) {
              const next = await run<Page>('get', { id: p.id })
              if (live.current === p && !saving.current && !Object.keys(pending.current).length) {
                if (next.trashed) await action.current('home')
                else {
                  reflect(next)
                  setEpoch((e) => e + 1)
                  toast('Updated from ' + next.updatedBy)
                }
              }
            }
          }
        }
      } finally {
        busy = false
      }
    }, 1400)
    const select = () => {
      const selection = window.getSelection()
      if (!selection || !live.current) return
      const root = document.querySelector(
        'article[data-id="' + CSS.escape(live.current.id) + '"] .rich-editor',
      )
      if (!root?.contains(selection.anchorNode) || !root.contains(selection.focusNode)) return
      const start = selectionBlock(selection.anchorNode)
      quoteBlock.current = start && start === selectionBlock(selection.focusNode) ? start : ''
      quote.current = selection.toString().slice(0, 8000)
    }
    const links = (e: MouseEvent) => {
      if (live.current && openDocument(e.target as Element, live.current)) {
        e.preventDefault()
        e.stopPropagation()
        return
      }
      const anchor = (e.target as Element).closest?.('a[href]') as HTMLAnchorElement | undefined
      if (!anchor) return
      const url = anchor.getAttribute('href') || ''
      if (!url) return
      e.preventDefault()
      e.stopPropagation()
      if (url.startsWith('folio://date/')) {
        const content = anchor.closest<HTMLElement>('.bn-block-content')
        const block = content?.closest<HTMLElement>('[data-id]')?.dataset.id
        const page = anchor.closest<HTMLElement>('article[data-id]')?.dataset.id
        if (!live.current || !content || !block || page !== live.current.id) {
          toast('Open the original page to review this date')
          return
        }
        const ordinal = Array.from(content.querySelectorAll('a[href^="folio://date/"]')).indexOf(anchor)
        void flush()
          .then(() => {
            if (live.current?.id === page)
              overlay({ type: 'dateMention', detail: { page, at: { block, ordinal, href: url } } })
          })
          .catch((e) => toast(message(e)))
      } else if (url.startsWith('folio://page/'))
        void action.current(e.altKey && e.shiftKey ? 'window' : e.metaKey ? 'linkedTab' : 'open', url)
      else if (isLocalFile(url)) void run('download', { link: url })
      else if (/^https?:|^mailto:|^tel:/.test(url)) void action.current('external', url)
      else toast('This link has no accessible local destination')
    }
    document.addEventListener('selectionchange', select)
    document.addEventListener('click', links, true)
    return () => {
      clearInterval(poll)
      stop()
      window.removeEventListener('unhandledrejection', errors)
      document.removeEventListener('selectionchange', select)
      document.removeEventListener('click', links, true)
      mode.removeEventListener('change', handle)
    }
  }, [])
  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])
  useEffect(() => {
    document.title = (doc?.title || navName[where] || 'Untitled') + ' – Folio'
  }, [where, doc?.title])
  const ctx: Context = {
    index,
    pages,
    byId,
    where,
    doc,
    theme,
    epoch,
    nav,
    peek,
    prefs,
    refresh,
    create,
    update,
    draft,
    flush,
    reload,
    act,
    overlay,
    panel,
    setPanel,
    skill,
    pickSkill,
    toast,
    choose,
    quote,
    quoteBlock,
    focusTitle,
  }
  if (fatal)
    return (
      <div className="empty">
        <h2>Folio could not start</h2>
        {fatal}
      </div>
    )
  if (index.serial < 0)
    return (
      <div className="launch">
        <img src="assets/logo.svg" alt="Folio" />
      </div>
    )
  const primary = preview?.background ?? doc
  const eligible =
    preview?.rows.filter((id) => {
      const p = byId.get(id)
      return p && !p.trashed
    }) ?? []
  const position = eligible.indexOf(doc?.id ?? '')
  const step = (direction: number) => {
    const id = eligible[position + direction]
    if (id) void peek(id, eligible, preview?.mode)
  }
  return (
    <AppContext.Provider value={ctx}>
      <MeetingRecorder />
      <div
        className={'app ' + (!sidebar ? 'hide-sidebar ' : '') + (panel ? 'has-panel' : '')}
        style={{ '--side': index.prefs.sidebar + 'px' } as React.CSSProperties}
      >
        {sidebar && <Sidebar />}
        <main>
          <div className="topbar">
            <Btn label="Toggle sidebar" icon={PanelLeft} onClick={() => toggle((s) => !s)} />
            <Btn
              label="Back"
              icon={ChevronLeft}
              disabled={!preview && !current.i}
              onClick={() => travel(-1)}
            />
            <Btn
              label="Forward"
              icon={ChevronRight}
              disabled={current.i === current.stack.length - 1}
              onClick={() => travel(1)}
            />
            <div className="crumbs">
              {pathFor(doc ?? undefined, byId)
                .slice(-3)
                .map((p) => (
                  <React.Fragment key={p.id}>
                    <button
                      className="crumb truncate"
                      onClick={(e) => nav(p.id, e.altKey && e.shiftKey ? 'window' : e.metaKey)}
                    >
                      {p.title || 'Untitled'}
                    </button>
                    <span>/</span>
                  </React.Fragment>
                ))}
              {doc && <IconOf p={doc} size={15} />}
              <span className="truncate current">{doc ? doc.title || 'Untitled' : navName[where]}</span>
            </div>
            <div className="top-actions">
              {doc && (
                <>
                  <span className="saved">
                    {dirty ? (
                      'Saving…'
                    ) : doc.locked ? (
                      <>
                        <Lock size={12} /> Locked
                      </>
                    ) : (
                      <>
                        <Check size={13} /> Saved
                      </>
                    )}
                  </span>
                  <Btn
                    icon={Star}
                    className={doc.favourite ? 'starred' : ''}
                    label={doc.favourite ? 'Remove from favourites' : 'Add to favourites'}
                    onClick={() => act('favourite')}
                  />
                  <Btn
                    label="Comments"
                    className={panel === 'comments' ? 'open' : ''}
                    icon={MessageSquare}
                    onClick={() => act('comments')}
                  />
                </>
              )}
              <Btn
                icon={Sparkles}
                label="Ask Glimmer"
                className={'ask-top ' + (panel === 'ai' ? 'open' : '')}
                onClick={() => act('ai')}
              >
                Ask
              </Btn>
              {doc && (
                <Pop label="Page options" width={255} trigger={<Ellipsis size={19} />}>
                  {(close) => <PageMenu p={doc} close={close} />}
                </Pop>
              )}
            </div>
          </div>
          {tabs.length > 1 && (
            <div className="tabs">
              {tabs.map((t, i) => {
                const id = t.stack[t.i],
                  page = byId.get(id)
                return (
                  <div key={t.key} className={'tab ' + (tab === i ? 'selected' : '')}>
                    <button onClick={() => go(id, tabs, i)}>
                      {page ? <IconOf p={page} size={14} /> : <Home size={14} />}
                      <span className="truncate">{page?.title || navName[id] || 'Untitled'}</span>
                    </button>
                    <Btn icon={X} label="Close tab" size={12} onClick={() => closeTab(i)} />
                  </div>
                )
              })}
              <Btn label="New tab" icon={Plus} onClick={() => act('tab')} />
            </div>
          )}
          {replace && doc?.id === replace.id && (
            <Replace key={doc.id} page={doc} initial={replace.initial} close={() => showReplace(undefined)} />
          )}
          {find !== null && (
            <div className="find">
              <input
                autoFocus
                value={find}
                placeholder="Find in page"
                onChange={(e) => {
                  setFind(e.target.value)
                  void run('find', { query: e.target.value })
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void run('find', { query: find, next: true, prev: e.shiftKey })
                  if (e.key === 'Escape') {
                    setFind(null)
                    void run('find', { query: '' })
                  }
                }}
              />
              {doc && !doc.locked && <Btn onClick={() => act('replace')}>Replace</Btn>}
              <Btn
                icon={X}
                label="Close find"
                onClick={() => {
                  setFind(null)
                  void run('find', { query: '' })
                }}
              />
            </div>
          )}
          <div className="body-area">
            <div className="scroll-area" key={current.key} inert={!!preview}>
              <ErrorBoundary key={where + '-' + (preview?.epoch ?? epoch)} onHome={() => nav('home')}>
                {primary ? <PageEditor p={primary} /> : <Dashboard />}
              </ErrorBoundary>
            </div>
            {preview && doc && (
              <div
                className={'peek-layer ' + preview.mode}
                onMouseDown={(e) => {
                  if (e.target === e.currentTarget) void closePeek()
                }}
              >
                <section
                  role="dialog"
                  aria-label="Page peek"
                  className="peek-frame"
                  onKeyDown={(e) => {
                    if (
                      e.defaultPrevented ||
                      modal ||
                      document.querySelector('.popover,.file-display,.bn-suggestion-menu')
                    )
                      return
                    if (e.key === 'Escape') {
                      e.preventDefault()
                      void closePeek()
                    }
                    if (e.metaKey && e.altKey && ['ArrowUp', 'ArrowDown'].includes(e.key)) {
                      e.preventDefault()
                      step(e.key === 'ArrowUp' ? -1 : 1)
                    }
                  }}
                >
                  <div className="peek-tools">
                    <Btn icon={X} label="Close peek" onClick={closePeek} />
                    <Btn icon={Maximize2} label="Open as full page" onClick={() => nav(doc.id)} />
                    <Btn
                      icon={preview.mode === 'side' ? RectangleHorizontal : PanelRight}
                      label={preview.mode === 'side' ? 'Centre peek' : 'Side peek'}
                      onClick={() =>
                        setPreview({ ...preview, mode: preview.mode === 'side' ? 'centre' : 'side' })
                      }
                    />
                    <span className="spacer" />
                    <small>
                      {position + 1} of {eligible.length}
                    </small>
                    <Btn
                      icon={ChevronUp}
                      label="Previous record"
                      disabled={position <= 0}
                      onClick={() => step(-1)}
                    />
                    <Btn
                      icon={ChevronDown}
                      label="Next record"
                      disabled={position < 0 || position + 1 >= eligible.length}
                      onClick={() => step(1)}
                    />
                  </div>
                  <div key={doc.id + '-' + epoch} className="peek-document" tabIndex={-1} ref={focusPeek}>
                    <ErrorBoundary onHome={closePeek}>
                      <PageEditor p={doc} />
                    </ErrorBoundary>
                  </div>
                </section>
              </div>
            )}
            {panel && <SidePanel key={panel} />}
          </div>
        </main>
      </div>
      {modal && <Overlays m={modal} />}
      <FilePreview />
      {issue && (
        <Modal
          close={() => {}}
          title="Your edits need attention"
          footer={
            <>
              <Btn className="border" onClick={reload}>
                Discard my changes and reload
              </Btn>
              <Btn
                className="primary"
                onClick={async () => {
                  const p = live.current!
                  const saved = await run<Page>('create', {
                    kind: 'page',
                    title: (p.title || 'Untitled') + ' · recovered',
                    blocks: p.blocks,
                    icon: p.icon,
                    cover: p.cover,
                    props: p.props,
                  })
                  await reload()
                  await nav(saved.id)
                }}
              >
                Save my edits as a new page
              </Btn>
            </>
          }
        >
          {issue}
          <p>The current version on disk is unchanged.</p>
        </Modal>
      )}
      {notice && (
        <div className="toast" role="status">
          {notice.s}
          {notice.undo && (
            <button
              onClick={() => {
                notice.undo?.()
                setNotice(null)
              }}
            >
              Undo
            </button>
          )}
          <Btn icon={X} label="Dismiss" size={15} onClick={() => setNotice(null)} />
        </div>
      )}
    </AppContext.Provider>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
