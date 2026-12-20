import { useEffect, useState } from 'react'
import { cleanId, linkedUrl } from '../core/types'
import { ArrowUpRight, Check, FileText, Paperclip, Search, Table2, X } from 'lucide-react'
import { Btn, IconOf, Modal, pathFor, run, useApp } from './common'
import { documentType, readableFile, type Reference } from '../core/documentKinds'
import type { Attachment } from '../core/store'
type LocalFile = Attachment & { url: string; pages: string[] }
export type Picked = { key: string; title: string; file: boolean }
export const sourceURL = (s: Reference) => s.url ?? s.id
export function SourcePicker({
  items,
  save,
  close,
}: {
  items: Picked[]
  save: (items: Picked[]) => void
  close: () => void
}) {
  const { pages, doc, byId, index } = useApp()
  const [things, choose] = useState(items),
    [search, set] = useState(''),
    [tab, change] = useState('Pages'),
    [files, setFiles] = useState<LocalFile[]>([]),
    [error, fail] = useState('')
  useEffect(() => {
    run<LocalFile[]>('attachments')
      .then((rows) => setFiles(rows.filter(readableFile)))
      .catch((e) => fail(e.message))
  }, [index.serial])
  const keys = new Set(things.map((p) => p.key))
  const chosenFiles = things.filter((p) => p.file).length
  const compatible = (p: Picked) =>
    things.filter(
      (x) =>
        x.file ||
        p.file ||
        cleanId(x.key) !== cleanId(p.key) ||
        (x.key.includes('?v=') && p.key.includes('?v=')),
    )
  const toggle = (p: Picked) =>
    choose(keys.has(p.key) ? things.filter((x) => x.key !== p.key) : [...compatible(p), p])
  const filter = search.toLocaleLowerCase().trim().split(/\s+/)
  const current = (id: string) => (id === doc?.id ? 0 : index.prefs.recent.includes(id) ? 1 : 2)
  const options =
    tab === 'Files'
      ? files.map((f) => ({
          key: f.id,
          title: f.name,
          file: true,
          parent: f.pages[0],
          sub:
            (documentType(f.name) === 'image' ? 'Recognise text · ' : '') +
            (byId.get(f.pages[0])?.title || 'Untitled'),
        }))
      : tab === 'Views'
        ? pages
            .filter((p) => !!p.db && !p.trashed)
            .flatMap((p) =>
              p.db!.views.map((v) => ({
                key: linkedUrl(p.id, v.id),
                title: (p.title || 'Untitled database') + ' / ' + v.name,
                file: false,
                parent: p.id,
                sub: [
                  v.type.slice(0, 1).toUpperCase() + v.type.slice(1),
                  v.filters?.length ? 'Filtered' : 'All matching rows',
                  v.visible ? v.visible.length + ' properties' : 'All properties',
                ].join(' · '),
              })),
            )
        : pages
            .filter((p) => !p.trashed)
            .map((p) => ({
              key: p.id,
              title: p.title || 'Untitled',
              file: false,
              parent: p.id,
              sub:
                p.id === doc?.id
                  ? 'Current page'
                  : pathFor(p, byId)
                      .map((x) => x.title || 'Untitled')
                      .join(' / ') || 'Workspace',
            }))
  const visible = options
    .filter((p) => filter.every((s) => (p.title + ' ' + p.sub).toLocaleLowerCase().includes(s)))
    .sort((a, b) => current(a.parent) - current(b.parent) || a.title.localeCompare(b.title))
  const [count, more] = useState(80)
  return (
    <Modal
      title="Choose sources"
      width={548}
      close={close}
      className="choose-sources"
      footer={
        <>
          <small>
            {things.length} of 8 sources · {chosenFiles} of 4 files
          </small>
          <span className="spacer" />
          <Btn onClick={close}>Cancel</Btn>
          <Btn className="primary" disabled={!things.length} onClick={() => save(things)}>
            Use sources
          </Btn>
        </>
      }
    >
      <div className="row-actions scope-tabs">
        {['Pages', 'Views', 'Files'].map((name) => (
          <Btn
            key={name}
            icon={name === 'Files' ? Paperclip : name === 'Views' ? Table2 : FileText}
            onClick={() => {
              change(name)
              set('')
              more(80)
            }}
            aria-pressed={tab === name}
          >
            {name}
          </Btn>
        ))}
      </div>
      {things.length > 0 && <Picking items={things} remove={toggle} />}
      <label className="source-search">
        <Search size={16} />
        <input
          type="search"
          autoFocus
          placeholder={
            tab === 'Files'
              ? 'Filter by file name or page'
              : tab === 'Views'
                ? 'Filter by database or view'
                : 'Filter by title or parent'
          }
          aria-label="Filter sources"
          value={search}
          onChange={(e) => {
            set(e.target.value)
            more(80)
          }}
        />
      </label>
      <div className="source-results">
        {visible.slice(0, count).map((p) => (
          <button
            type="button"
            key={p.key}
            className="source-choice"
            aria-pressed={keys.has(p.key)}
            disabled={!keys.has(p.key) && (compatible(p).length >= 8 || (p.file && chosenFiles >= 4))}
            onClick={() => toggle(p)}
          >
            {p.file ? (
              <Paperclip size={16} />
            ) : tab === 'Views' ? (
              <Table2 size={16} />
            ) : (
              <IconOf p={byId.get(p.key)} />
            )}
            <span className="source-detail grow">
              <span className="truncate">{p.title}</span>
              <small className="truncate">{p.sub}</small>
            </span>
            {keys.has(p.key) && <Check size={16} />}
          </button>
        ))}
        {count < visible.length && <Btn onClick={() => more(count + 80)}>More results</Btn>}
        {!visible.length && <div className="empty-section">No matching sources</div>}
      </div>
      <small>
        {tab === 'Files'
          ? 'Choose PDFs, images or UTF-8 files already attached to Folio. Images and scanned pages use on-device text recognition.'
          : tab === 'Views'
            ? 'Choose a saved view for its filtered rows and visible fields. Choosing a view removes the whole database from this selection.'
            : 'Glimmer will read excerpts from the sources you choose. A database includes a summary and selected rows.'}
      </small>
      {error && <p className="danger">{error}</p>}
    </Modal>
  )
}
export function Picking({
  items,
  remove,
  disabled = false,
}: {
  items: Picked[]
  remove: (p: Picked) => void
  disabled?: boolean
}) {
  const { byId } = useApp()
  return (
    <div className="picked-sources">
      {items.map((p) => (
        <button
          key={p.key}
          title={p.title}
          disabled={disabled}
          onClick={() => remove(p)}
          aria-label={'Remove ' + p.title}
        >
          {p.file ? (
            <Paperclip size={13} />
          ) : p.key.includes('?v=') ? (
            <Table2 size={13} />
          ) : (
            <IconOf p={byId.get(p.key)} size={13} />
          )}
          <span className="truncate">{p.title}</span>
          <X size={12} />
        </button>
      ))}
    </div>
  )
}

export function openReference(s: Reference, nav: (key: string) => Promise<void>) {
  if (s.file_id && s.url) window.dispatchEvent(new CustomEvent('folio-preview', { detail: s.url }))
  else void nav(sourceURL(s))
}
export function Evidence({
  sources,
  initial = 0,
  preview = false,
  close,
}: {
  sources: Reference[]
  initial?: number
  preview?: boolean
  close: () => void
}) {
  const { nav, byId } = useApp()
  const [which, pick] = useState(initial)
  const current = sources[which]
  const [links, show] = useState(false)
  return (
    <Modal
      title={preview ? 'Preview sources' : 'Sources used'}
      width={714}
      close={close}
      className="evidence-modal"
      footer={
        <>
          {current && (
            <Btn
              icon={ArrowUpRight}
              onClick={() => {
                close()
                openReference(current, nav)
              }}
            >
              {current.view ? 'Open view' : current.file_id ? 'Open file' : 'Open page'}
            </Btn>
          )}
          <span className="spacer" />
          <Btn onClick={close} className="primary">
            Done
          </Btn>
        </>
      }
    >
      {!current ? (
        <p>No sources matched. Try a different term or select a page, a saved view or a file.</p>
      ) : (
        <>
          <p>
            {preview
              ? 'Folio reads these sources again when you send. Previewing does not start the model.'
              : 'These are the excerpts included with this question. Opening a source shows its latest version.'}
          </p>
          <div className="evidence-tabs">
            {sources.map((s, i) => (
              <button
                className="truncate"
                aria-pressed={which === i}
                key={sourceURL(s)}
                title={s.title}
                onClick={() => {
                  pick(i)
                  show(false)
                }}
              >
                [{i + 1}] {s.title || 'Untitled'}
              </button>
            ))}
          </div>
          <div className="evidence-note">
            {current.notice || (current.revision ? 'Revision ' + current.revision : 'Attached file')}
            {!!current.rows?.length && (
              <Btn icon={links ? FileText : Table2} onClick={() => show(!links)}>
                {links ? 'Read excerpt' : 'Open rows'}
              </Btn>
            )}
          </div>
          {current.revision && byId.get(current.id)?.rev !== current.revision && (
            <small>The original page has changed since it was read.</small>
          )}
          {links ? (
            <div className="evidence-rows">
              {current.rows?.map((r, i) => (
                <button
                  className="row"
                  key={r.id}
                  onClick={() => {
                    close()
                    void nav(r.id)
                  }}
                >
                  <span className="muted">{i + 1}</span>
                  <span className="truncate grow">{r.title || 'Untitled'}</span>
                  {byId.get(r.id)?.rev !== r.rev && <small>Changed</small>}
                  <ArrowUpRight size={14} />
                </button>
              ))}
            </div>
          ) : (
            <pre key={which} className="evidence-text">
              {current.excerpt}
            </pre>
          )}
        </>
      )}
    </Modal>
  )
}
