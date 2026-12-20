import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  useLayoutEffect,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { symbolUri, scenes } from '../core/art'
import { reviewState } from '../core/wiki'
import { BadgeCheck, Check, Database, FileText, CalendarDays, Mic, X, type LucideIcon } from 'lucide-react'
import {
  type Summary,
  type Index,
  type Page,
  type PageInput,
  type Patch,
  type Preferences,
  type Value,
  isLocalFile,
  stringValue,
} from '../core/types'
declare global {
  interface Window {
    folio: {
      run: (op: string, data?: any) => Promise<any>
      receive: (f: (event: string, value?: string) => void) => () => void
    }
  }
}
export async function run<T = any>(op: string, data: any = {}): Promise<T> {
  try {
    return await window.folio.run(op, data)
  } catch (e) {
    throw Error((e as Error).message.replace(/^Error invoking remote method 'folio:run': (Error: )?/, ''))
  }
}
export const upload = async (file: File) =>
  run<string>('upload', { name: file.name, type: file.type, bytes: new Uint8Array(await file.arrayBuffer()) })
export interface Overlay {
  type: string
  id?: string
  parent?: string | null
  select?: (id: string) => void
  filter?: (p: Summary) => boolean
  title?: string
  query?: string
  detail?: any
}
export type Panel = 'properties' | 'comments' | 'history' | 'ai' | 'outline' | null
export interface Context {
  index: Index
  pages: Summary[]
  byId: Map<string, Summary>
  where: string
  doc: Page | null
  theme: 'light' | 'dark'
  epoch: number
  nav: (id: string, newTab?: boolean | 'window') => Promise<void>
  peek: (id: string, rows: string[], mode?: 'page' | 'side' | 'centre') => Promise<void>
  prefs: (a: Partial<Preferences>) => Promise<void>
  refresh: () => Promise<void>
  create: (
    a?: PageInput & { fromTemplate?: import('../core/templates').RowChoice },
    open?: boolean,
  ) => Promise<Page>
  update: (id: string, patch: Patch, rev?: number) => Promise<Page>
  draft: (patch: Patch) => void
  flush: () => Promise<void>
  reload: () => Promise<void>
  act: (name: string, id?: string) => Promise<void>
  overlay: (modal: Overlay | null) => void
  panel: Panel
  setPanel: (p: Panel) => void
  skill?: import('../core/skills').SkillPick
  pickSkill: (s?: import('../core/skills').SkillPick) => void
  toast: (s: string, undo?: () => void) => void
  choose: (o: Overlay) => void
  quote: React.MutableRefObject<string>
  quoteBlock: React.MutableRefObject<string>
  focusTitle: React.MutableRefObject<boolean>
}
export const AppContext = createContext<Context>(null!)
export const useApp = () => useContext(AppContext)
export type Icon = LucideIcon
export function Btn({
  icon: Icon,
  label,
  size = 17,
  children,
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { icon?: LucideIcon; label?: string; size?: number }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={'btn ' + (!children ? 'square ' : '') + className}
      {...props}
    >
      {Icon && <Icon size={size} strokeWidth={1.8} />}
      {children}
    </button>
  )
}
const grapheme = new Intl.Segmenter('en', { granularity: 'grapheme' })
export function IconOf({ p, size = 17 }: { p?: Pick<Page, 'kind' | 'icon'>; size?: number }) {
  const src = symbolUri(p?.icon)
  if (src) return <img alt="" className="symbol-icon" src={src} width={size} height={size} />
  if (typeof p?.icon === 'string' && isLocalFile(p.icon))
    return <img className="page-icon" src={p.icon} style={{ height: size, width: size }} />
  if (
    p?.icon &&
    typeof p.icon === 'string' &&
    p.icon.length <= 64 &&
    grapheme.segment(p.icon).containing(0)?.segment === p.icon &&
    p.icon.trim()
  )
    return (
      <span
        aria-hidden="true"
        className="emoji"
        style={{ fontSize: size, lineHeight: 1, width: size + 3, overflow: 'hidden' }}
      >
        {p.icon}
      </span>
    )
  const I =
    p?.kind === 'database'
      ? Database
      : p?.kind === 'meeting'
        ? Mic
        : p?.kind === 'event'
          ? CalendarDays
          : FileText
  return <I className="neutral" size={size} strokeWidth={1.65} />
}
export function Row({
  children,
  icon: I,
  onClick,
  hint,
  className = '',
  active = false,
  disabled = false,
}: {
  children: ReactNode
  icon?: LucideIcon
  onClick?: React.MouseEventHandler<HTMLButtonElement>
  hint?: ReactNode
  className?: string
  active?: boolean
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      className={'row ' + (active ? 'active ' : '') + className}
      onClick={onClick}
    >
      {I && <I size={17} strokeWidth={1.7} />}
      <span className="grow truncate">{children}</span>
      {hint}
      {active && <Check size={15} />}
    </button>
  )
}
export function Pop({
  children,
  trigger,
  width = 225,
  align = 'right',
  label,
  plain = false,
  className = '',
  disabled = false,
}: {
  children: (close: () => void) => ReactNode
  trigger: ReactNode
  width?: number
  align?: 'left' | 'right'
  label?: string
  plain?: boolean
  className?: string
  disabled?: boolean
}) {
  const ref = useRef<HTMLButtonElement>(null),
    pop = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    if (!open) return
    const position = () => {
      if (!ref.current || !pop.current) return
      const b = ref.current.getBoundingClientRect(),
        el = pop.current
      const w = el.offsetWidth,
        h = el.offsetHeight
      el.style.left =
        Math.max(6, Math.min(innerWidth - w - 7, align === 'left' ? b.left : b.right - w)) + 'px'
      el.style.top =
        Math.max(
          6,
          b.bottom + h + 10 > innerHeight && b.top > h + 6
            ? b.top - h - 6
            : Math.min(innerHeight - h - 7, b.bottom + 5),
        ) + 'px'
    }
    const outside = (e: Event) => {
      if (!ref.current?.contains(e.target as Node) && !pop.current?.contains(e.target as Node)) setOpen(false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setOpen(false)
        ref.current?.focus()
      }
    }
    position()
    const obs = new ResizeObserver(position)
    if (pop.current) obs.observe(pop.current)
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('keydown', key, true)
    window.addEventListener('resize', position)
    window.addEventListener('scroll', position, true)
    return () => {
      obs.disconnect()
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position, true)
    }
  }, [open, align])
  return (
    <>
      <button
        type="button"
        aria-label={label}
        title={label}
        disabled={disabled}
        ref={ref}
        className={(plain ? '' : 'btn ') + className + (open ? ' open' : '')}
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation()
          setOpen((o) => !o)
        }}
      >
        {trigger}
      </button>
      {open &&
        createPortal(
          <div
            ref={pop}
            className="popover"
            style={{ width }}
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {children(() => setOpen(false))}
          </div>,
          document.body,
        )}
    </>
  )
}
export function Modal({
  title,
  children,
  width = 520,
  close,
  footer,
  className = '',
}: {
  title?: string
  children: ReactNode
  width?: number
  close: () => void
  footer?: ReactNode
  className?: string
}) {
  const frame = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const previous = document.activeElement as HTMLElement
    const frameEl = frame.current
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close()
      }
      if (e.key === 'Tab' && frameEl && !document.querySelector('.popover')) {
        const items = [
          ...frameEl.querySelectorAll<HTMLElement>(
            'button:not([disabled]),input,select,textarea,[tabindex="0"]',
          ),
        ]
        if (items.length && e.shiftKey && document.activeElement === items[0]) {
          e.preventDefault()
          items.at(-1)?.focus()
        } else if (items.length && !e.shiftKey && document.activeElement === items.at(-1)) {
          e.preventDefault()
          items[0]?.focus()
        }
      }
    }
    window.addEventListener('keydown', key)
    if (!frameEl?.contains(document.activeElement))
      frameEl?.querySelector<HTMLElement>('input,textarea,button')?.focus()
    return () => {
      window.removeEventListener('keydown', key)
      previous?.focus?.()
    }
  }, [])
  return createPortal(
    <div
      className={'scrim ' + className}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div role="dialog" aria-modal="true" aria-label={title} className="modal" ref={frame} style={{ width }}>
        {title && (
          <header>
            <h2>{title}</h2>
            <Btn icon={X} label="Close" onClick={close} />
          </header>
        )}
        <div className="modal-body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </div>,
    document.body,
  )
}
export function FieldLabel({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="form-field">
      <span>{label}</span>
      {children}
    </label>
  )
}
export function Input({
  value,
  onCommit,
  placeholder,
  disabled = false,
  type = 'text',
  className = '',
  autoFocus = false,
  label,
}: {
  value: string
  onCommit: (s: string) => void
  placeholder?: string
  disabled?: boolean
  type?: string
  className?: string
  autoFocus?: boolean
  label?: string
}) {
  const [s, set] = useState(value),
    editing = useRef(false)
  useEffect(() => {
    if (!editing.current) set(value)
  }, [value])
  return (
    <input
      autoFocus={autoFocus}
      aria-label={label ?? placeholder}
      className={className}
      value={s}
      disabled={disabled}
      type={type}
      placeholder={placeholder}
      onFocus={() => (editing.current = true)}
      onChange={(e) => set(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          e.currentTarget.blur()
        }
        if (e.key === 'Escape') {
          e.stopPropagation()
          set(value)
          editing.current = false
          e.currentTarget.blur()
        }
      }}
      onBlur={() => {
        if (editing.current && s !== value) onCommit(s)
        editing.current = false
      }}
    />
  )
}
export const colours = ['blue', 'green', 'orange', 'violet', 'pink', 'teal', 'red', 'yellow', 'grey']
export function colour(v: string) {
  if (/done|complete|shipped|approved|pass|ready|^live$|resolved|verified/i.test(v)) return 'green'
  if (/block|critical|urgent|high|fail|^p0$|^p1$/i.test(v)) return 'red'
  if (/progress|active|doing|build|^in /i.test(v)) return 'blue'
  if (/medium|review|pending|waiting|^p2$/i.test(v)) return 'orange'
  if (/not started|backlog|todo|to do|low|planned|^p3$/i.test(v) || !v) return 'grey'
  return colours[Array.from(v).reduce((sum, c) => sum + c.charCodeAt(0), 0) % colours.length]
}
export function Tag({
  value,
  shade,
  dot = false,
}: {
  value: Value | undefined
  shade?: string
  dot?: boolean
}) {
  const s = stringValue(value)
  return (
    <span className={'tag ' + (shade || colour(s))} title={s}>
      {dot && <i />}
      <span className="truncate">{s || 'Empty'}</span>
    </span>
  )
}
export function when(
  s: string,
  opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' },
): string {
  if (!s) return ''
  if (s.includes('/') && /^\d{4}-\d\d-\d\d/.test(s))
    return s
      .split('/')
      .map((part) => when(part, opts))
      .join(' – ')
  const d = new Date(s.length === 10 ? s + 'T12:00' : s)
  return isNaN(d.valueOf()) ? s : d.toLocaleDateString('en-GB', opts)
}
export function ago(s: string) {
  const elapsed = Math.max(0, Date.now() - Date.parse(s)),
    m = Math.floor(elapsed / 60000)
  return !m
    ? 'Just now'
    : m < 60
      ? m + 'm ago'
      : m < 1440
        ? Math.floor(m / 60) + 'h ago'
        : m < 10080
          ? Math.floor(m / 1440) + 'd ago'
          : when(s)
}
export const navName: Record<string, string> = {
  home: 'Home',
  inbox: 'Inbox',
  tasks: 'My tasks',
  calendar: 'Calendar',
  trash: 'Bin',
  meetings: 'Meetings',
  files: 'Files',
  all: 'All pages',
  templates: 'Templates',
  guide: 'Folio guide',
}
export function pathFor(p: Summary | Page | undefined, byId: Map<string, Summary>) {
  const path: Summary[] = []
  while (p?.parent) {
    const next = byId.get(p.parent)
    if (!next || path.includes(next)) break
    path.unshift(next)
    p = next
  }
  return path
}
export const coverNames = scenes
export function coverUrl(name: string) {
  return isLocalFile(name)
    ? name
    : 'folio-app://ui/assets/' + (coverNames.includes(name) ? name : 'coast') + '.svg'
}
export function PageLink({ id, hint }: { id: string; hint?: ReactNode }) {
  const { byId, nav } = useApp(),
    p = byId.get(id)
  if (!p || p.trashed) return null
  return (
    <button className="row page-link" onClick={(e) => nav(id, e.altKey && e.shiftKey ? 'window' : e.metaKey)}>
      <IconOf p={p} />
      <span className="truncate grow">{p.title || 'Untitled'}</span>
      {reviewState(p) === 'verified' && (
        <BadgeCheck className="verified-badge" aria-label="Verified" size={15} />
      )}
      {hint}
    </button>
  )
}
export function Empty({
  icon: I,
  title,
  children,
}: {
  icon: LucideIcon
  title: string
  children?: ReactNode
}) {
  return (
    <div className="empty">
      <I size={30} strokeWidth={1.4} />
      <b>{title}</b>
      {children}
    </div>
  )
}
