import { useEffect, useState, useRef } from 'react'
import { Download, RefreshCw, ArrowUpRight } from 'lucide-react'
import { Btn, Modal, run, useApp } from './common'

type Status = {
  current: string
  latest?: string
  notes?: string
  size?: number
  patch?: boolean
  ready?: string
  packaged: boolean
  downloading: boolean
}
export function UpdatePanel() {
  const { overlay, flush } = useApp()
  const [status, set] = useState<Status>()
  const [busy, work] = useState('Checking GitHub…')
  const activity = useRef(busy)
  activity.current = busy
  const [problem, fail] = useState('')
  const [progress, change] = useState(0)
  async function check() {
    fail('')
    work('Checking GitHub…')
    try {
      set(await run('updateStatus'))
      set(await run('checkUpdates'))
    } catch (e) {
      fail(
        (e as Error).message.includes('fetch failed')
          ? 'Cannot reach GitHub. Check your connection and try again.'
          : (e as Error).message,
      )
    } finally {
      work('')
    }
  }
  useEffect(() => {
    void check()
    return window.folio.receive((event, n) => {
      if (event === 'updateProgress') change(Number(n))
      if (event === 'closeAborted') work('')
    })
  }, [])
  async function download(full: boolean) {
    work('Downloading')
    change(0)
    fail('')
    try {
      set(await run('downloadUpdate', { version: status?.latest, full }))
    } catch (e) {
      fail((e as Error).message)
      set(await run('updateStatus'))
    } finally {
      work('')
    }
  }
  async function install() {
    work('Verifying the app and saving your work…')
    fail('')
    try {
      await flush()
      await run('installUpdate', { version: status?.ready })
    } catch (e) {
      fail((e as Error).message)
      work('')
    }
  }
  const downloading = busy === 'Downloading'
  const info =
    problem && !status?.ready
      ? 'Update unavailable'
      : status?.ready
        ? 'Ready to install Folio ' + status.ready
        : status?.size
          ? 'Folio ' + status.latest + ' is available'
          : status?.latest
            ? 'Folio is up to date'
            : 'Software update'
  return (
    <Modal
      title="Folio updates"
      close={() => {
        if (activity.current !== 'Downloading') overlay(null)
      }}
      width={510}
    >
      <h3>{info}</h3>
      {status && <p className="muted">Installed version {status.current} · Apple silicon</p>}
      {status?.size && (
        <p style={{ whiteSpace: 'pre-wrap', maxHeight: 180, overflow: 'auto' }}>{status.notes}</p>
      )}
      {busy && (
        <div role="status">
          {downloading
            ? progress < 0
              ? 'Verifying and preparing Folio…'
              : busy + ' · ' + progress + '%'
            : busy}
          {downloading && (
            <>
              <progress
                style={{ width: '100%', accentColor: 'var(--accent)' }}
                value={progress < 0 ? undefined : progress}
                max={100}
              />
              <Btn onClick={() => run('cancelUpdate')}>Cancel download</Btn>
            </>
          )}
        </div>
      )}
      {problem && (
        <p role="alert" className="danger">
          {problem}
        </p>
      )}
      {!busy && (
        <>
          {status?.ready ? (
            <>
              <p>
                Folio will save open pages, keep the previous app and restart. Your workspace and separate
                Codex bridge stay in place.
              </p>
              <Btn className="primary" onClick={install}>
                Install and restart
              </Btn>
              <Btn onClick={() => overlay(null)}>Later</Btn>
            </>
          ) : (
            <>
              {status?.size && status.packaged && !status.downloading && (
                <>
                  <Btn className="primary" icon={Download} onClick={() => download(false)}>
                    Download {status.patch ? 'patch' : 'update'} · {(status.size / 1000000).toFixed(1)} MB
                  </Btn>
                  {status.patch && <Btn onClick={() => download(true)}>Download full app instead</Btn>}
                </>
              )}
              {status?.downloading && <p>A download is running in another window.</p>}
              <Btn icon={RefreshCw} onClick={check}>
                Check again
              </Btn>
            </>
          )}
        </>
      )}
      <hr />
      <p className="muted">
        Checks are manual. Folio contacts GitHub without sending page content or workspace details.
      </p>
      <Btn
        icon={ArrowUpRight}
        onClick={() => run('external', { href: 'https://github.com/crabclawai-coder/folio/releases/latest' })}
      >
        Release notes and manual downloads
      </Btn>
    </Modal>
  )
}
