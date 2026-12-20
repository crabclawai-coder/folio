import { useRef, useState, type ReactNode } from 'react'
import {
  ArrowUpRight,
  Check,
  ClipboardCopy,
  Download,
  FilePlus2,
  Folder,
  FolderInput,
  FolderPlus,
  FolderMinus,
  Files,
  Paperclip,
  Upload,
  MoreHorizontal,
} from 'lucide-react'
import { Btn, Modal, Pop, Row, Empty, FieldLabel, useApp, run, upload, IconOf, pathFor } from './common'
import { type Page, type Summary, type Block } from '../core/types'
import { folderItems, managedFile } from '../core/folderBlocks'
import type { Attachment } from '../core/store'
type Item = Attachment & { url: string; pages: string[] }
const size = (n: number) =>
  n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n >= 1024 ? Math.ceil(n / 1024) + ' KB' : n + ' B'
const preview = (url: string) => window.dispatchEvent(new CustomEvent('folio-preview', { detail: url }))
const filesKey = 'application/x-folio-attachment'
export function dragFile(e: React.DragEvent, url: string) {
  e.dataTransfer.setData(filesKey, url)
  e.dataTransfer.effectAllowed = 'copy'
}
function label(p: Summary, byId: Map<string, Summary>) {
  return [...pathFor(p, byId), p].map((q) => q.title || 'Untitled').join(' / ')
}
function titleOrder(a: Summary, b: Summary) {
  return a.title.localeCompare(b.title, 'en-GB', { numeric: true })
}
export function NewFolder({ parent, files }: { parent?: string; files?: string[] }) {
  const { overlay, refresh, nav, byId, flush, toast } = useApp()
  const [name, type] = useState('')
  const [busy, work] = useState(false)
  const [problem, error] = useState('')
  const owner = byId.get(parent || '')
  const close = () => overlay(null)
  const add = async () => {
    if (busy || !name.trim()) return
    work(true)
    try {
      await flush()
      const result = await run<Page>('newFolder', { title: name, parent, rev: owner?.rev, files })
      await refresh()
      close()
      if (files?.length) toast('Added to ' + result.title)
      else await nav(result.id)
    } catch (e) {
      error((e as Error).message)
    } finally {
      work(false)
    }
  }
  return (
    <Modal
      title="New folder"
      width={420}
      close={close}
      footer={
        <>
          <Btn onClick={close}>Cancel</Btn>
          <Btn disabled={busy || !name.trim()} className="primary" onClick={add}>
            Create folder
          </Btn>
        </>
      }
    >
      <FieldLabel label="Folder name">
        <input
          aria-label="Folder name"
          autoFocus
          placeholder="Project files"
          value={name}
          onChange={(e) => type(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) void add()
          }}
        />
      </FieldLabel>
      <p className="muted">
        {owner ? 'Inside ' + label(owner, byId) : 'Top-level folder in your private workspace'}
      </p>
      {problem && (
        <p role="alert" className="danger">
          {problem}
        </p>
      )}
    </Modal>
  )
}
export function FileDestination({
  links,
  moveFrom,
}: {
  links: string[]
  moveFrom?: { id: string; rev: number }
}) {
  const { pages, byId, overlay, refresh, flush, reload, toast, doc } = useApp()
  const [q, filter] = useState('')
  const [busy, working] = useState(false)
  const [problem, fail] = useState('')
  const available = pages
    .filter(
      (p) =>
        p.folder &&
        !p.locked &&
        p.id !== moveFrom?.id &&
        label(p, byId).toLowerCase().includes(q.toLowerCase()),
    )
    .sort(titleOrder)
  const choose = async (p: Summary) => {
    if (busy) return
    try {
      working(true)
      await flush()
      const dest = moveFrom
        ? {
            id: moveFrom.id,
            rev: moveFrom.rev,
            change: { command: 'move_files', files: links, to: p.id, destination_revision: p.rev },
          }
        : { id: p.id, rev: p.rev, change: { command: 'add_files', files: links } }
      await run('updateFolder', dest)
      if (doc && (doc.id === p.id || doc.id === moveFrom?.id)) await reload()
      else await refresh()
      toast((moveFrom ? 'Moved to ' : 'Saved in ') + p.title)
      overlay(null)
    } catch (e) {
      fail((e as Error).message)
    } finally {
      working(false)
    }
  }
  return (
    <Modal title={moveFrom ? 'Move to folder' : 'Add to folder'} close={() => overlay(null)} width={480}>
      <input
        type="search"
        aria-label="Find a folder"
        placeholder="Find a folder"
        autoFocus
        value={q}
        onChange={(e) => filter(e.target.value)}
      />
      <div className="folder-options">
        {available.map((p) => (
          <Row key={p.id} icon={Folder} disabled={busy} onClick={() => choose(p)}>
            {label(p, byId)}
          </Row>
        ))}
      </div>
      {!available.length && <p className="muted">No matching unlocked folders.</p>}
      {!moveFrom && (
        <Btn icon={FolderPlus} onClick={() => overlay({ type: 'newFolder', detail: { files: links } })}>
          New folder
        </Btn>
      )}
      {problem && (
        <p role="alert" className="danger">
          {problem}
        </p>
      )}
    </Modal>
  )
}
export function FolderGrid({ within, search = '' }: { within?: string; search?: string }) {
  const { pages, nav, byId, flush, toast, refresh } = useApp()
  const [over, mark] = useState('')
  const list = pages
    .filter(
      (p) =>
        p.folder &&
        (within
          ? p.parent === within
          : search
            ? label(p, byId).toLowerCase().includes(search.toLowerCase())
            : !byId.get(p.parent || '')?.folder),
    )
    .sort(titleOrder)
  if (!list.length) return null
  return (
    <div className="folder-grid">
      {list.map((p) => (
        <button
          type="button"
          key={p.id}
          className={'folder-tile ' + (over === p.id ? 'over' : '')}
          title={label(p, byId)}
          onClick={(e) => nav(p.id, e.altKey && e.shiftKey ? 'window' : e.metaKey)}
          onDragOver={(e) => {
            if (!p.locked && e.dataTransfer.types.includes(filesKey)) {
              e.preventDefault()
              e.stopPropagation()
              mark(p.id)
            }
          }}
          onDragLeave={() => mark('')}
          onDrop={async (e) => {
            const link = e.dataTransfer.getData(filesKey)
            if (!link || p.locked) return
            e.preventDefault()
            e.stopPropagation()
            mark('')
            await flush()
            await run('updateFolder', {
              id: p.id,
              rev: p.rev,
              change: { command: 'add_files', files: [link] },
            })
            await refresh()
            toast('Saved in ' + p.title)
          }}
        >
          <IconOf p={p} size={24} />
          <span className="truncate">
            {p.title || 'Untitled'}
            <small className="truncate">
              {byId.get(p.parent || '')?.title || 'Private'}
              {p.locked ? ' · Locked' : ''}
            </small>
          </span>
          <ArrowUpRight size={14} />
        </button>
      ))}
    </div>
  )
}
export function AttachmentPicker({ entries, folder }: { entries: Item[]; folder: Page }) {
  const { overlay, flush, reload, byId, toast } = useApp()
  const [q, filter] = useState('')
  const [chosen, pick] = useState<string[]>([])
  const existing = new Set(folderItems(folder))
  const [busy, work] = useState(false)
  const [error, fail] = useState('')
  const list = entries.filter(
    (f) =>
      !existing.has(f.url) &&
      [f.name, ...f.pages.map((id) => byId.get(id)?.title)].join(' ').toLowerCase().includes(q.toLowerCase()),
  )
  const add = async () => {
    if (busy) return
    try {
      work(true)
      await flush()
      await run('updateFolder', {
        id: folder.id,
        rev: folder.rev,
        change: { command: 'add_files', files: chosen },
      })
      await reload()
      overlay(null)
      toast('Added ' + chosen.length + (chosen.length === 1 ? ' file' : ' files'))
    } catch (e) {
      fail((e as Error).message)
    } finally {
      work(false)
    }
  }
  return (
    <Modal
      title="Add existing files"
      width={550}
      close={() => overlay(null)}
      footer={
        <>
          <Btn onClick={() => overlay(null)}>Cancel</Btn>
          <Btn className="primary" disabled={!chosen.length || busy} onClick={add}>
            Add {chosen.length || ''} {chosen.length === 1 ? 'file' : 'files'}
          </Btn>
        </>
      }
    >
      <input
        type="search"
        autoFocus
        placeholder="Search files and pages"
        value={q}
        onChange={(e) => filter(e.target.value)}
      />
      <div className="folder-options">
        {list.map((f) => (
          <label key={f.id} className="folder-pick">
            <input
              type="checkbox"
              checked={chosen.includes(f.url)}
              disabled={!chosen.includes(f.url) && chosen.length >= 500}
              onChange={(e) =>
                pick(e.target.checked ? [...chosen, f.url] : chosen.filter((k) => k !== f.url))
              }
            />
            <span className="truncate">
              {f.name}
              <small className="truncate">
                {byId.get(f.pages[0])?.title || 'Untitled'} · {size(f.size)}
              </small>
            </span>
            {chosen.includes(f.url) && <Check size={15} />}
          </label>
        ))}
      </div>
      {!list.length && <p className="muted">No more matching files to add.</p>}
      <p className="muted">The same local file can appear on several pages.</p>
      {error && (
        <p role="alert" className="danger">
          {error}
        </p>
      )}
    </Modal>
  )
}

function FileRows({ p, entries }: { p: Page; entries: Item[] }) {
  const { overlay, refresh, reload, flush, toast } = useApp()
  const [checked, pick] = useState<string[]>([])
  const [query, filter] = useState('')
  const [confirm, set] = useState<string[]>([])
  const urls = new Set(folderItems(p))
  const blockIds = new Map(p.blocks.map((b) => [managedFile(b), b.id]))
  const files = entries.filter((f) => urls.has(f.url)).sort(titleOrderByFile)
  const rows = files.filter((f) => f.name.toLowerCase().includes(query.toLowerCase()))
  const chosen = checked.filter((v) => urls.has(v))
  const move = (links: string[]) =>
    overlay({ type: 'fileDestination', detail: { links, moveFrom: { id: p.id, rev: p.rev } } })
  const unlink = async () => {
    await flush()
    await run('updateFolder', { id: p.id, rev: p.rev, change: { command: 'remove_files', files: confirm } })
    await reload()
    pick([])
    set([])
    await refresh()
    toast('Removed from this folder')
  }
  return (
    <>
      {!!files.length && (
        <div className="folder-tally">
          <input
            type="search"
            value={query}
            aria-label="Search this folder"
            placeholder="Find a file…"
            onChange={(e) => filter(e.target.value)}
          />
          <span className="spacer" />
          {chosen.length && !p.locked ? (
            <>
              <Btn onClick={() => pick([])}>Clear {chosen.length}</Btn>
              <Btn icon={FolderInput} onClick={() => move(chosen)}>
                Move
              </Btn>
              <Btn onClick={() => set(chosen)}>Remove</Btn>
            </>
          ) : (
            <small>
              {files.length} {files.length === 1 ? 'file' : 'files'} ·{' '}
              {size(files.reduce((n, f) => n + f.size, 0))}
            </small>
          )}
        </div>
      )}
      {rows.map((f) => (
        <div
          key={f.id}
          className="folder-file"
          data-id={blockIds.get(f.url)}
          draggable
          onDragStart={(e) => dragFile(e, f.url)}
        >
          {!p.locked && (
            <input
              type="checkbox"
              aria-label={'Select ' + f.name}
              checked={chosen.includes(f.url)}
              disabled={!chosen.includes(f.url) && chosen.length >= 500}
              onChange={(e) =>
                pick(e.target.checked ? [...chosen, f.url] : chosen.filter((k) => k !== f.url))
              }
            />
          )}
          <button className="file-title grow" onClick={() => preview(f.url)}>
            {f.type.startsWith('image/') ? (
              <img loading="lazy" src={f.url} alt="" />
            ) : (
              <Paperclip size={17} />
            )}
            <span className="truncate">{f.name}</span>
          </button>
          <small>{size(f.size)}</small>
          <Btn icon={Download} label={'Save ' + f.name} onClick={() => run('download', { link: f.url })} />
          <Pop trigger={<MoreHorizontal size={16} />} label={'File options for ' + f.name}>
            {(close) => (
              <>
                <Row
                  icon={ClipboardCopy}
                  onClick={() => {
                    close()
                    void run('copy', { text: f.url })
                    toast('Local file link copied')
                  }}
                >
                  Copy local link
                </Row>
                <Row
                  icon={FolderPlus}
                  onClick={() => {
                    close()
                    overlay({ type: 'fileDestination', detail: { links: [f.url] } })
                  }}
                >
                  Add to another folder
                </Row>
                {!p.locked && (
                  <>
                    <Row
                      icon={FolderInput}
                      onClick={() => {
                        close()
                        move([f.url])
                      }}
                    >
                      Move to folder
                    </Row>
                    <Row
                      icon={FolderMinus}
                      onClick={() => {
                        close()
                        set([f.url])
                      }}
                    >
                      Remove from this folder
                    </Row>
                  </>
                )}
              </>
            )}
          </Pop>
        </div>
      ))}
      {!rows.length && !!query && <p className="muted">No files match this search.</p>}
      {!!confirm.length && (
        <Modal
          title="Remove from this folder?"
          width={420}
          close={() => set([])}
          footer={
            <>
              <Btn onClick={() => set([])}>Cancel</Btn>
              <Btn onClick={unlink} className="danger">
                Remove from folder
              </Btn>
            </>
          }
        >
          <p>
            Remove{' '}
            {confirm.length === 1
              ? files.find((f) => f.url === confirm[0])?.name
              : confirm.length + ' references'}{' '}
            from {p.title || 'this folder'}?
          </p>
          <p className="muted">
            Other pages keep their files. You can recover this folder’s previous contents in Version history.
          </p>
        </Modal>
      )}
    </>
  )
}
function titleOrderByFile(a: Item, b: Item) {
  return a.name.localeCompare(b.name, 'en-GB', { numeric: true })
}
const simple = (b: Block) =>
  managedFile(b) || (b.type === 'paragraph' && !b.children?.length && !b.content?.length)
export function FolderContent({ p, entries, children }: { p: Page; entries: Item[]; children: ReactNode }) {
  const { flush, toast, overlay, reload, nav, pages, byId } = useApp()
  const [busy, work] = useState(false)
  const [over, mark] = useState(false)
  const [edit, write] = useState(false)
  const [error, problem] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const sub = pages.filter((q) => q.folder && q.parent === p.id)
  const rich = edit || !p.blocks.every(simple)
  const add = async (files: File[], link?: string) => {
    if (p.locked || busy || (!files.length && !link)) return
    work(true)
    problem('')
    try {
      if (files.length > 500 || files.some((f) => f.size > 512 * 1024 ** 2))
        throw Error('Choose up to 500 files, each under 512 MB.')
      await flush()
      const links = link ? [link] : []
      for (const f of files) links.push(await upload(f))
      await run('updateFolder', { id: p.id, rev: p.rev, change: { command: 'add_files', files: links } })
      await reload()
      toast('Files saved in Folio')
    } catch (e) {
      problem((e as Error).message)
    } finally {
      work(false)
    }
  }
  const open = () => input.current?.click()
  return (
    <section
      className={'folder-page ' + (over ? 'folder-over' : '')}
      onDragOver={(e) => {
        if (
          rich ||
          p.locked ||
          (!e.dataTransfer.types.includes('Files') && !e.dataTransfer.types.includes(filesKey))
        )
          return
        e.preventDefault()
        e.stopPropagation()
        mark(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) mark(false)
      }}
      onDrop={(e) => {
        if (rich || p.locked) return
        e.preventDefault()
        e.stopPropagation()
        mark(false)
        void add(Array.from(e.dataTransfer.files), e.dataTransfer.getData(filesKey))
      }}
    >
      <div className="folder-actions">
        <Btn icon={Files} onClick={() => nav('files')}>
          All files
        </Btn>
        {!!p.parent && byId.get(p.parent)?.folder && (
          <Btn icon={Folder} onClick={() => nav(p.parent!)}>
            Parent folder
          </Btn>
        )}
        <span className="spacer" />
        {!p.locked && (
          <>
            <Btn
              icon={FolderPlus}
              onClick={async () => {
                await flush()
                overlay({ type: 'newFolder', id: p.id })
              }}
            >
              New folder
            </Btn>
            <Btn
              icon={FilePlus2}
              disabled={busy}
              onClick={() => overlay({ type: 'pickerAttachments', detail: { folder: p, entries } })}
            >
              Add existing
            </Btn>
            <Btn className="primary" icon={Upload} disabled={busy} onClick={open}>
              {busy ? 'Adding…' : 'Upload'}
            </Btn>
            <input
              hidden
              ref={input}
              type="file"
              multiple
              aria-label="Upload folder files"
              onChange={(e) => {
                void add(Array.from(e.currentTarget.files || []))
                e.target.value = ''
              }}
            />
          </>
        )}
      </div>
      {error && (
        <p role="alert" className="danger">
          {error}
        </p>
      )}
      <FolderGrid within={p.id} />
      {!p.locked && !sub.length && !folderItems(p).length && !rich && (
        <button className="folder-drop" onClick={open}>
          <Folder size={32} />
          <b>Drop files here</b>or choose files on your Mac
        </button>
      )}
      {p.locked && !sub.length && !p.blocks.length && (
        <Empty icon={Folder} title="Empty folder">
          Unlock this page to add files.
        </Empty>
      )}
      <FileRows p={p} entries={entries} />
      {p.blocks.every(simple) && !p.locked && (
        <Btn
          className="folder-edit"
          onClick={async () => {
            await flush()
            write(!edit)
          }}
        >
          {edit ? 'Show file list only' : 'Edit as page'}
        </Btn>
      )}
      {rich && children}
    </section>
  )
}
