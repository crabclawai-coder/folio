import { useEffect, useState } from 'react'
import { Clipboard, FolderOpen, Globe, Inbox, Plus, Trash2 } from 'lucide-react'
import type { Clip } from '../core/clips'
import type { Page } from '../core/types'
import { Btn, Empty, FieldLabel, Modal, Row, run, useApp } from './common'
export function ClipEditor({ ticket }: { ticket?: string }) {
  const { pages, byId, doc, overlay, refresh, nav, toast } = useApp()
  const [data, set] = useState<Clip | null>(null),
    [note, annotate] = useState(''),
    [error, fail] = useState(''),
    [busy, wait] = useState(false)
  const [search, filter] = useState(''),
    [where, choose] = useState(doc && !doc.locked ? doc.id : ''),
    [field, pick] = useState<string | null>(null)
  const [confirm, warn] = useState(false)
  const destination = byId.get(where)
  const fields = destination?.db?.fields.filter((f) => f.type === 'url') || []
  const selected = field ?? (fields[0] ? 'field:' + fields[0].name : 'body')
  const options = pages
    .filter(
      (p) =>
        !p.locked &&
        !p.template &&
        (p.id === where || p.title.toLowerCase().includes(search.trim().toLowerCase())),
    )
    .sort((a, b) => (a.kind === 'row' ? 1 : 0) - (b.kind === 'row' ? 1 : 0) || a.title.localeCompare(b.title))
  useEffect(() => {
    run<Clip>(ticket ? 'readClip' : 'clipboardClip', { key: ticket })
      .then(set)
      .catch((e) => fail(e.message))
  }, [ticket])
  const change = (part: Partial<Clip>) => {
    if (data) {
      set({ ...data, ...part })
      fail('')
    }
  }
  const close = () => overlay(null)
  const save = async () => {
    if (!data || busy) return
    wait(true)
    fail('')
    try {
      const result = await run<{ page: Page; pending?: boolean }>('saveClip', {
        key: ticket,
        input: {
          ...data,
          note,
          parent: where || null,
          rev: destination?.rev,
          add_url: !!destination?.db && selected === 'new',
          url_field: destination?.db && selected.startsWith('field:') ? selected.slice(6) : undefined,
        },
      })
      close()
      await refresh()
      await nav(result.page.id)
      toast(result.pending ? 'Saved. The pending copy is still available.' : 'Clip saved')
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  const discard = async () => {
    if (!confirm) {
      warn(true)
      return
    }
    try {
      await run('releaseClip', { key: ticket })
      close()
      toast('Pending clip discarded')
    } catch (e) {
      fail((e as Error).message)
    }
  }
  return (
    <Modal
      width={660}
      title={ticket ? 'Review web clip' : 'Clip from clipboard'}
      className="clip-editor"
      close={close}
      footer={
        <>
          {ticket && data ? (
            <Btn className="danger" icon={Trash2} size={15} disabled={busy} onClick={discard}>
              {confirm ? 'Discard for good' : 'Discard clip'}
            </Btn>
          ) : (
            <Btn icon={Globe} size={15} onClick={() => overlay({ type: 'clipSetup' })}>
              Web Clipper
            </Btn>
          )}
          <span className="spacer" />
          <Btn disabled={busy} onClick={close}>
            {ticket ? 'Later' : 'Cancel'}
          </Btn>
          <Btn
            className="primary"
            icon={Plus}
            disabled={
              busy || !data || (!data.content.trim() && !data.url.trim()) || (!!where && !destination)
            }
            onClick={save}
          >
            Save clip
          </Btn>
        </>
      }
    >
      {data && (
        <>
          {data.truncated && (
            <p className="danger">Only part of this page was captured. Check the passage below.</p>
          )}
          <FieldLabel label="Title">
            <input
              autoFocus
              value={data.title}
              maxLength={500}
              placeholder="Untitled"
              onChange={(e) => change({ title: e.target.value })}
            />
          </FieldLabel>
          <FieldLabel label="Source link">
            <input
              value={data.url}
              type="url"
              placeholder="https://"
              onChange={(e) => change({ url: e.target.value })}
            />
          </FieldLabel>
          <div className="clip-where">
            <FieldLabel label="Find a destination">
              <input
                type="search"
                placeholder="Search by title"
                value={search}
                onChange={(e) => filter(e.target.value)}
              />
            </FieldLabel>
            <FieldLabel label="Save in">
              <select
                value={where}
                onChange={(e) => {
                  choose(e.target.value)
                  pick(null)
                }}
              >
                <option value="">Private · new page</option>
                {options.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.kind === 'database' ? 'Database · ' : ''}
                    {p.title || 'Untitled'}
                    {p.parent ? ' · ' + (byId.get(p.parent)?.title || 'Untitled') : ''}
                  </option>
                ))}
              </select>
            </FieldLabel>
          </div>
          {destination?.db && data.url && (
            <FieldLabel label="Store the link">
              <select value={selected} onChange={(e) => pick(e.target.value)}>
                <option value="body">In the page body only</option>
                {fields.map((f) => (
                  <option key={f.name} value={'field:' + f.name}>
                    Also in {f.name}
                  </option>
                ))}
                <option value="new">Also create a URL property</option>
              </select>
            </FieldLabel>
          )}
          <FieldLabel label="Your note">
            <input
              placeholder="Why save this?"
              maxLength={10000}
              value={note}
              onChange={(e) => annotate(e.target.value)}
            />
          </FieldLabel>
          <FieldLabel label="Clipped content">
            <textarea
              rows={7}
              placeholder="Paste or type text here, or save the link on its own."
              value={data.content}
              onChange={(e) => change({ content: e.target.value })}
            />
          </FieldLabel>
          <div className="clip-controls">
            <label className="field-check">
              <input
                type="checkbox"
                checked={data.format === 'markdown'}
                onChange={(e) => change({ format: e.target.checked ? 'markdown' : 'text' })}
              />{' '}
              Use Markdown formatting
            </label>
            <small>{data.content.length.toLocaleString('en-GB')} characters</small>
          </div>
        </>
      )}
      {!!error && (
        <p className="danger" role="alert">
          {error}
        </p>
      )}
    </Modal>
  )
}
export function PendingClips() {
  const { overlay } = useApp()
  const [list, show] = useState<{ title: string; key: string; time: number }[]>([])
  useEffect(() => {
    run('pendingClips').then(show)
  }, [])
  return (
    <Modal
      title="Pending web clips"
      close={() => overlay(null)}
      footer={
        <>
          <Btn icon={Globe} onClick={() => overlay({ type: 'clipSetup' })}>
            Set up Web Clipper
          </Btn>
          <span className="spacer" />
          <Btn icon={Clipboard} onClick={() => overlay({ type: 'clipboardClip' })}>
            Clip from clipboard
          </Btn>
        </>
      }
    >
      {!list.length ? (
        <Empty title="No pending clips" icon={Inbox}>
          Send a page from the browser or use ⌘ ⌥ V with copied text.
        </Empty>
      ) : (
        <>
          <p>
            Clips stay on this Mac until saved or discarded. Pending clips are outside search and backups.
          </p>
          {list.map((c) => (
            <Row
              key={c.key}
              icon={Globe}
              hint={new Date(c.time).toLocaleDateString('en-GB')}
              onClick={() => overlay({ type: 'reviewClip', id: c.key })}
            >
              {c.title}
            </Row>
          ))}
        </>
      )}
    </Modal>
  )
}
export function ClipSetup() {
  const { overlay } = useApp()
  const [info, set] = useState<{ path: string; available: boolean } | null>(null),
    [browser, choose] = useState('Chrome'),
    [error, fail] = useState(''),
    [done, finish] = useState(false)
  useEffect(() => {
    run('clipSetup').then(set)
  }, [])
  const connect = async () => {
    try {
      await run('connectClipper', { browser })
      finish(true)
      fail('')
    } catch (e) {
      fail((e as Error).message)
    }
  }
  return (
    <Modal
      title="Set up Web Clipper"
      className="clip-setup"
      width={560}
      close={() => overlay(null)}
      footer={
        <>
          <Btn onClick={() => overlay(null)}>Close</Btn>
          <span className="spacer" />
          <Btn className="primary" icon={FolderOpen} disabled={!info?.available} onClick={connect}>
            {done ? 'Show extension again' : 'Connect and show folder'}
          </Btn>
        </>
      }
    >
      <p>
        For any browser, copy a link or passage and press <b>⌘ ⌥ V</b> in Folio. The optional extension can
        also send the current page for review.
      </p>
      <FieldLabel label="Browser">
        <select
          value={browser}
          onChange={(e) => {
            choose(e.target.value)
            finish(false)
          }}
        >
          <option>Chrome</option>
          <option>Chrome for Testing</option>
          <option>Chromium</option>
        </select>
      </FieldLabel>
      <ol>
        <li>
          Choose <b>Connect and show folder</b>. This registers Folio’s local clipper helper for the selected
          browser.
        </li>
        <li>
          Open <b>chrome://extensions</b> in that browser. Enable <b>Developer mode</b>, then{' '}
          <b>Load unpacked</b> and select the Web Clipper folder.
        </li>
        <li>
          Pin Folio. On an ordinary web page, choose its toolbar icon, then <b>Review in Folio</b>. Check the
          text and choose a destination before saving.
        </li>
      </ol>
      {info?.available ? <code>{info.path}</code> : <p>Use the Folio installer first.</p>}
      <p>
        The extension runs on request. It omits forms, remote images and most URL parameters. Review anything
        private before saving it.
      </p>
      {error && (
        <p role="alert" className="danger">
          {error}
        </p>
      )}
    </Modal>
  )
}
