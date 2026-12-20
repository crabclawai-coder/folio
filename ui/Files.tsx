import React, { useEffect, useState } from 'react'
import {
  Archive,
  FolderPlus,
  FolderInput,
  Download,
  File,
  FileText,
  Film,
  Paperclip,
  Music2,
  Search,
  ScanText,
  X,
  Image as ImageIcon,
  Mic,
  LoaderCircle,
  Copy,
  Square,
} from 'lucide-react'
import { Btn, Empty, Modal, PageLink, Pop, Row, run, useApp, upload } from './common'
import { documentType, readableFile, type FileText as DocumentResult } from '../core/documentKinds'
import type { Attachment } from '../core/store'
import { FolderGrid, FolderContent, dragFile } from './FileFolders'
import { block, walkBlocks } from '../core/blocks'
import { isLocalFile, today, type Page } from '../core/types'
type Item = Attachment & { url: string; pages: string[] }
const category = (item: Item) =>
  item.type.startsWith('image/')
    ? 'Images'
    : item.type.startsWith('video/')
      ? 'Videos'
      : item.type.startsWith('audio/')
        ? 'Audio'
        : item.name.toLowerCase().endsWith('.zip')
          ? 'Archives'
          : 'Documents'
const size = (n: number) =>
  n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n >= 1024 ? Math.ceil(n / 1024) + ' KB' : n + ' B'
const preview = (url: string) => window.dispatchEvent(new CustomEvent('folio-preview', { detail: url }))
function FileIcon({ item }: { item: Item }) {
  const type = category(item)
  const I =
    type === 'Images'
      ? ImageIcon
      : type === 'Videos'
        ? Film
        : type === 'Audio'
          ? Music2
          : type === 'Archives'
            ? Archive
            : FileText
  return (
    <span className="file-icon">
      {type === 'Images' ? <img loading="lazy" src={item.url} alt="" /> : <I size={19} />}
    </span>
  )
}
function useFiles() {
  const { index } = useApp()
  const [files, setFiles] = useState<Item[]>([])
  useEffect(() => {
    let active = true
    void run<Item[]>('attachments').then((v) => {
      if (active) setFiles(v)
    })
    return () => {
      active = false
    }
  }, [index.serial])
  return files
}
export function FolderPage({ p, children }: { p: Page; children: React.ReactNode }) {
  const entries = useFiles()
  return (
    <FolderContent p={p} entries={entries}>
      {children}
    </FolderContent>
  )
}
export function FileList() {
  const entries = useFiles()
  const { byId, nav, overlay } = useApp()
  const [q, set] = useState(''),
    [group, choose] = useState('All'),
    [sort, order] = useState('Recently edited')
  const updated = (f: Item) =>
    f.pages
      .map((id) => byId.get(id)?.updated || '')
      .sort()
      .at(-1) || ''
  const options = ['All', ...new Set(entries.map(category).sort())]
  const filtered = entries
    .filter(
      (f) =>
        (group === 'All' || category(f) === group) &&
        [f.name, ...f.pages.map((id) => byId.get(id)?.title || '')]
          .join(' ')
          .toLowerCase()
          .includes(q.toLowerCase()),
    )
    .sort((a, b) =>
      sort === 'Name'
        ? a.name.localeCompare(b.name, 'en-GB', { numeric: true })
        : sort === 'Largest'
          ? b.size - a.size
          : updated(b).localeCompare(updated(a)),
    )
  return (
    <>
      <div className="filter-bar files-toolbar">
        <div className="input-icon grow">
          <Search size={16} />
          <input value={q} placeholder="Search by file or page name" onChange={(e) => set(e.target.value)} />
          {q && <Btn label="Clear" icon={X} size={14} onClick={() => set('')} />}
        </div>
        <Btn icon={FolderPlus} onClick={() => overlay({ type: 'newFolder' })}>
          New folder
        </Btn>
        <select aria-label="Filter files" value={group} onChange={(e) => choose(e.target.value)}>
          {options.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
        <select aria-label="Sort files" value={sort} onChange={(e) => order(e.target.value)}>
          {['Recently edited', 'Name', 'Largest'].map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      </div>
      <FolderGrid search={q} />
      <div className="file-tally">
        {filtered.length} {filtered.length === 1 ? 'file' : 'files'} ·{' '}
        {size(filtered.reduce((n, f) => n + f.size, 0))}
      </div>
      {filtered.map((f) => (
        <div key={f.id} className="attachment-line" draggable onDragStart={(e) => dragFile(e, f.url)}>
          <button className="file-title" onClick={() => preview(f.url)}>
            <FileIcon item={f} />
            <span title={f.name} className="truncate">
              {f.name}
            </span>
          </button>
          {f.pages.length > 1 ? (
            <Pop
              trigger={
                <span className="truncate">
                  {byId.get(f.pages[0])?.title || 'Untitled'} · +{f.pages.length - 1}
                </span>
              }
              label={'Locations for ' + f.name}
              className="file-parent"
              width={294}
            >
              {(close) => (
                <>
                  {f.pages.map((id) => (
                    <Row
                      key={id}
                      onClick={() => {
                        close()
                        void nav(id)
                      }}
                    >
                      {byId.get(id)?.title || 'Untitled'}
                    </Row>
                  ))}
                </>
              )}
            </Pop>
          ) : (
            <button title="Open page" className="file-parent truncate" onClick={() => nav(f.pages[0])}>
              {byId.get(f.pages[0])?.title || 'Untitled'}
            </button>
          )}
          <span className="file-size">{size(f.size)}</span>
          <Btn
            label={'Add ' + f.name + ' to folder'}
            icon={FolderInput}
            onClick={() => overlay({ type: 'fileDestination', detail: { links: [f.url] } })}
          />
          <Btn label={'Save ' + f.name} icon={Download} onClick={() => run('download', { link: f.url })} />
        </div>
      ))}
      {!filtered.length && (
        <Empty icon={Paperclip} title="No files found">
          Attach files to pages with the slash menu or drag them into the editor.
        </Empty>
      )}
    </>
  )
}
export function ImportRecording() {
  const input = React.useRef<HTMLInputElement>(null)
  const { create, toast } = useApp()
  const [busy, working] = useState(false)
  const add = async (file: File) => {
    if (
      !/\.(?:mp3|wav|m4a|flac|ogg|aac|aiff?|mp4|mov|m4v|mkv|webm|weba)$/i.test(file.name) ||
      file.size > 512 * 1024 * 1024
    ) {
      toast('Choose a supported recording up to 512 MB.')
      return
    }
    working(true)
    try {
      const url = await upload(file)
      const recording = block(/\.(mp4|mov|m4v|mkv|webm)$/i.test(file.name) ? 'video' : 'audio', undefined, {
        name: file.name,
        url,
      })
      await create({
        kind: 'meeting',
        icon: '🎙️',
        title: file.name.replace(/\.[^.]+$/, ''),
        props: { Date: today(), Participants: [] },
        blocks: [recording],
      })
      preview(url)
    } finally {
      working(false)
    }
  }
  return (
    <>
      <input
        ref={input}
        aria-label="Recording file"
        hidden
        type="file"
        accept="audio/*,video/*"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void add(file)
        }}
      />
      <Btn className="border" icon={Mic} disabled={busy} onClick={() => input.current?.click()}>
        Import recording
      </Btn>
      <Btn icon={Mic} className="border" onClick={() => window.dispatchEvent(new Event('folio-record'))}>
        Record meeting
      </Btn>
    </>
  )
}
function Transcript({ item, close }: { item: Item; close: () => void }) {
  const { doc, create, flush, update, toast, reload } = useApp()
  const [language, choose] = useState('en'),
    [busy, working] = useState(false),
    [error, fail] = useState(''),
    [text, set] = useState('')
  const pending = React.useRef(false)
  useEffect(
    () => () => {
      if (pending.current) void run('cancelSpeech')
    },
    [],
  )
  const start = async () => {
    pending.current = true
    working(true)
    fail('')
    try {
      set((await run('transcribe', { id: item.id, language })).transcript)
    } catch (e) {
      fail((e as Error).message)
    } finally {
      working(false)
      pending.current = false
    }
  }
  const insert = doc && !doc.locked && item.pages.includes(doc.id) && (doc.kind === 'meeting' || doc.meeting)
  const save = async () => {
    await flush()
    const blocks = [block('heading', 'Transcript', { level: 2 }), block('paragraph', text)]
    if (insert) {
      const original: Page = await run('get', { id: doc.id })
      if (original.rev !== doc.rev) throw Error('This note changed. Review the note before inserting.')
      await update(doc.id, { blocks: [...doc.blocks, ...blocks] }, doc.rev)
      await reload()
      toast('Transcript added to meeting note')
    } else {
      await create({
        title: item.name.replace(/\.[^.]+$/, ''),
        icon: '🎙️',
        kind: 'meeting',
        props: { Date: today(), Participants: [] },
        blocks: [
          block(item.type.startsWith('video/') ? 'video' : 'audio', undefined, {
            url: item.url,
            name: item.name,
          }),
          ...blocks,
        ],
      })
    }
    close()
  }
  return (
    <section className="transcript">
      {text ? (
        <>
          <b>Review transcript</b>
          {item.name.endsWith('.channels.weba') && (
            <small>Source labels estimate which channel was louder. Check for overlap or echo.</small>
          )}
          <details>
            <summary>Label speakers</summary>
            <p>Use a name or role for each timestamp. These labels stay in the text you save.</p>
            <div className="speaker-list">
              {text.split('\n').map((line, i) => {
                const m = /^(\d\d:\d\d:\d\d)\s+(?:\[([^\]]+)\]\s+)?(.+)/.exec(line)
                if (!m) return null
                return (
                  <div key={i} className="rule">
                    <time>{m[1]}</time>
                    <input
                      aria-label={'Speaker at ' + m[1]}
                      value={m[2] || ''}
                      placeholder="Speaker"
                      maxLength={60}
                      onChange={(e) => {
                        const label = e.target.value.replace(/[\[\]\r\n]/g, '')
                        set(
                          text
                            .split('\n')
                            .map((s, j) =>
                              j === i ? m[1] + '  ' + (label ? '[' + label + '] ' : '') + m[3] : s,
                            )
                            .join('\n'),
                        )
                      }}
                    />
                    <span className="truncate">{m[3]}</span>
                  </div>
                )
              })}
            </div>
          </details>
          <details>
            <summary>Listen by timestamp</summary>
            <div className="transcript-segments">
              {text.split('\n').map((line, i) => {
                const m = /^(\d\d):(\d\d):(\d\d)\s+(.+)/.exec(line)
                if (!m) return null
                return (
                  <button
                    key={i}
                    onClick={async (e) => {
                      const media = e.currentTarget
                        .closest('.file-dialog')
                        ?.querySelector<HTMLMediaElement>('audio,video')
                      if (!media) return
                      try {
                        media.currentTime = 3600 * Number(m[1]) + 60 * Number(m[2]) + Number(m[3])
                        await media.play()
                      } catch {
                        fail('Playback unavailable. Open the saved recording to listen.')
                      }
                    }}
                  >
                    <time>{line.slice(0, 8)}</time>
                    {m[4]}
                  </button>
                )
              })}
            </div>
          </details>
          <textarea rows={6} aria-label="Transcript" value={text} onChange={(e) => set(e.target.value)} />
          <div className="row-actions">
            <Btn icon={Copy} onClick={() => run('copy', { text })}>
              Copy transcript
            </Btn>
            <Btn className="primary" disabled={!text.trim()} onClick={save}>
              {insert ? 'Add to meeting note' : 'Save meeting note'}
            </Btn>
          </div>
        </>
      ) : (
        <div className="row-actions">
          {busy ? (
            <>
              <LoaderCircle size={16} className="spin" />
              Transcribing on this Mac…
              <Btn icon={Square} onClick={() => run('cancelSpeech')}>
                Stop
              </Btn>
            </>
          ) : (
            <>
              <select aria-label="Speech language" value={language} onChange={(e) => choose(e.target.value)}>
                <option value="en">English</option>
                <option value="auto">Detect language</option>
              </select>
              <Btn icon={Mic} className="border" onClick={start}>
                Transcribe locally
              </Btn>
              <small>Whisper · up to two hours</small>
            </>
          )}
        </div>
      )}
      {error && <p className="danger">{error}</p>}
    </section>
  )
}
function DocumentText({ item, close }: { item: Item; close: () => void }) {
  const { toast, create } = useApp()
  const [result, put] = useState<DocumentResult | null>(null),
    [text, set] = useState(''),
    [error, fail] = useState(''),
    [busy, working] = useState(false)
  const read = async () => {
    fail('')
    working(true)
    try {
      const r = await run<DocumentResult>('extractText', { id: item.id })
      put(r)
      set(r.text)
    } catch (e) {
      fail((e as Error).message)
    } finally {
      working(false)
    }
  }
  const save = async () => {
    working(true)
    try {
      const body = text
        .split(/\n\n+/)
        .filter((line) => line.trim())
        .flatMap((line) => line.match(/[\s\S]{1,8000}/gu) || [])
      if (body.length > 3500) throw Error('Save a smaller section or copy the text instead.')
      await create({
        title: 'Text from ' + item.name,
        icon: '📄',
        blocks: [
          block('file', undefined, { name: item.name, url: item.url }),
          ...body.map((line) => block('paragraph', line)),
        ],
      })
      close()
    } catch (e) {
      fail((e as Error).message)
    } finally {
      working(false)
    }
  }
  return (
    <section className="transcript extracted">
      {result ? (
        <>
          <b>Review extracted text</b> <small>· {text.length.toLocaleString('en-GB')} characters</small>
          {result.notice && (
            <div>
              <small>{result.notice}</small>
            </div>
          )}
          <textarea aria-label="Extracted text" rows={6} value={text} onChange={(e) => set(e.target.value)} />
          <div className="row-actions">
            <Btn
              icon={Copy}
              onClick={async () => {
                await run('copy', { text })
                toast('Copied')
              }}
            >
              Copy text
            </Btn>
            <Btn className="primary" disabled={busy || !text.trim()} onClick={save}>
              Save as page
            </Btn>
          </div>
        </>
      ) : busy ? (
        <div className="row-actions">
          <LoaderCircle size={16} className="spin" />
          Reading on this Mac…
        </div>
      ) : (
        <div className="row-actions">
          <Btn icon={ScanText} className="border" onClick={read}>
            Extract text
          </Btn>
          <small>Runs on this Mac. Check recognised text before saving.</small>
        </div>
      )}
      {error && <p className="danger">{error}</p>}
    </section>
  )
}
export function FilePreview() {
  const { index } = useApp()
  const [item, show] = useState<Item | null>(null),
    [text, setText] = useState('')
  useEffect(() => {
    const launch = async (e: Event) => {
      const url = (e as CustomEvent).detail
      if (!isLocalFile(url)) return
      const id = new URL(url).pathname.split('/')[1]
      const files = await run<Item[]>('attachments')
      const f = files.find((file) => file.id === id)
      if (!f) {
        await run('download', { link: url })
        return
      }
      setText('')
      if (/\.(md|markdown|txt|csv|json|html?)$/i.test(f.name) && f.size <= 2097152)
        setText(await run('textPreview', { id: f.id }))
      show(f)
    }
    window.addEventListener('folio-preview', launch)
    return () => window.removeEventListener('folio-preview', launch)
  }, [])
  if (!item) return null
  const group = category(item)
  return (
    <Modal
      width={880}
      className="file-dialog"
      title={item.name}
      close={() => show(null)}
      footer={
        <>
          <span className="muted">
            {group} · {size(item.size)}
          </span>
          <span className="spacer" />
          {item.type === 'application/pdf' && (
            <Btn icon={FileText} className="border" onClick={() => run('previewPdf', { id: item.id })}>
              Quick Look
            </Btn>
          )}
          <Btn icon={Download} className="primary" onClick={() => run('download', { link: item.url })}>
            Save a copy
          </Btn>
        </>
      }
    >
      <div className="file-display">
        {group === 'Images' ? (
          <img src={item.url} alt={item.name} />
        ) : group === 'Videos' ? (
          <video src={item.url} controls playsInline />
        ) : group === 'Audio' ? (
          <audio src={item.url} controls />
        ) : text ? (
          <pre>{text}</pre>
        ) : (
          <>
            <File size={44} />
            <span>
              {item.type === 'application/pdf'
                ? 'Preview with Quick Look or save a copy.'
                : 'Save a copy to open this file on your Mac.'}
            </span>
          </>
        )}
      </div>
      {readableFile(item) && documentType(item.name) !== 'text' && (
        <DocumentText item={item} key={item.id} close={() => show(null)} />
      )}
      {!index.speech && ['Audio', 'Videos'].includes(group) && (
        <p className="muted">
          Install local Whisper transcription using the offline guide to transcribe recordings.
        </p>
      )}
      {index.speech && ['Audio', 'Videos'].includes(group) && (
        <Transcript item={item} key={item.id} close={() => show(null)} />
      )}
      <div className="menu-caption">On {item.pages.length === 1 ? 'this page' : 'these pages'}</div>
      <div onClick={() => show(null)}>
        {item.pages.map((id) => (
          <PageLink id={id} key={id} />
        ))}
      </div>
    </Modal>
  )
}
export function PageFiles({ p }: { p: Page }) {
  const files = new Map<string, string>()
  walkBlocks(p.blocks, (b) => {
    const url = b.props?.url
    if (url && isLocalFile(url)) files.set(url, b.props?.name || 'Attachment')
  })
  if (!files.size) return null
  return (
    <Pop
      label="Page attachments"
      align="left"
      className="page-files"
      width={324}
      trigger={
        <>
          <Paperclip size={14} />
          {files.size} {files.size === 1 ? 'file' : 'files'}
        </>
      }
    >
      {(close) => (
        <>
          <div className="menu-caption">Files on this page</div>
          {[...files].map(([url, name]) => (
            <Row
              icon={File}
              key={url}
              onClick={() => {
                close()
                preview(url)
              }}
            >
              {name}
            </Row>
          ))}
        </>
      )}
    </Pop>
  )
}
export function openDocument(target: Element, p: Page) {
  const el = target.closest('.bn-file-name-with-icon')?.closest('[data-id]') as HTMLElement | undefined
  if (!el) return false
  let url: string | undefined
  walkBlocks(p.blocks, (b) => {
    if (b.id === el.dataset.id && b.type === 'file' && isLocalFile(b.props?.url || '')) url = b.props!.url
  })
  if (!url) return false
  preview(url)
  return true
}
