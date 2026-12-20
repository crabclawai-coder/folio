import { useState, useEffect, useRef } from 'react'
import { CheckCircle2, FileUp, LoaderCircle, Rows3 } from 'lucide-react'
import type { Page, Summary } from '../core/types'
import type { Sheet, Mapping, RowPreview } from '../core/spreadsheet'
import { Btn, Modal, run, useApp } from './common'
const types = [
  'text',
  'number',
  'date',
  'checkbox',
  'select',
  'multi_select',
  'url',
  'email',
  'phone',
  'person',
] as const
export function ImportRows({
  db,
  view,
  initial,
  close,
}: {
  db: Summary | Page
  view: string
  initial: string
  close: () => void
}) {
  const { flush, refresh, reload, doc, toast } = useApp()
  const labels = new Set([db.db!.title, ...db.db!.fields.map((f) => f.name)].map((h) => h.toLowerCase()))
  const firstIsHeader =
    !initial ||
    initial
      .split(/\r?\n/, 1)[0]
      .split('\t')
      .some((cell) => labels.has(cell.trim().toLowerCase()))
  const [sheet, put] = useState<Sheet>({
    text: initial,
    header: firstIsHeader,
    separator: initial ? 'tab' : 'auto',
    skip_duplicate_titles: false,
    view_id: view,
  })
  const [preview, show] = useState<RowPreview | null>(null)
  const [error, fail] = useState(''),
    [working, wait] = useState(false),
    [valid, checked] = useState(false),
    [busy, apply] = useState(false),
    [step, advance] = useState(initial ? 'review' : 'input')
  const selector = useRef<HTMLInputElement>(null)
  const saving = useRef(false)
  const change = (next: Partial<Sheet>) => {
    checked(false)
    fail('')
    put((old) => ({ ...old, ...next }))
  }
  useEffect(() => {
    if (step !== 'review') return
    let active = true
    wait(true)
    checked(false)
    const timer = setTimeout(async () => {
      try {
        await flush()
        const reply = await run<RowPreview>('previewRows', { id: db.id, sheet })
        if (active) {
          show(reply)
          checked(true)
          fail('')
        }
      } catch (e) {
        if (active) {
          fail((e as Error).message)
          show(null)
        }
      } finally {
        if (active) wait(false)
      }
    }, 160)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [sheet, step, db.id])
  const file = async (f: File) => {
    try {
      if (f.size > 4194304) throw Error('Choose a CSV or TSV file up to 4 MiB.')
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await f.arrayBuffer())
      change({ text, columns: undefined, separator: /\.tsv$/i.test(f.name) ? 'tab' : 'auto' })
    } catch (e) {
      fail(e instanceof TypeError ? 'Save the table as UTF-8 and try again.' : (e as Error).message)
    }
  }
  const column = (i: number, c: Mapping) => {
    if (!preview) return
    change({ columns: (sheet.columns || preview.columns).map((old, j) => (i === j ? c : old)) })
  }
  const finish = async () => {
    if (!valid || !preview?.preview_id || saving.current) return
    saving.current = true
    apply(true)
    fail('')
    try {
      const saved = await run('importRows', {
        id: db.id,
        rev: preview.rev,
        sheet,
        preview: preview.preview_id,
      })
      close()
      if (doc?.id === db.id) await reload()
      else await refresh()
      toast(
        'Added ' +
          saved.created +
          (saved.created === 1 ? ' row' : ' rows') +
          ' to ' +
          db.title +
          (saved.skipped ? ' · ' + saved.skipped + ' skipped' : ''),
      )
    } catch (e) {
      fail((e as Error).message)
      checked(false)
    } finally {
      saving.current = false
      apply(false)
    }
  }
  const edit = () => {
    advance('input')
    fail('')
    show(null)
    wait(false)
    checked(false)
  }
  const dismiss = () => {
    if (!saving.current) close()
  }
  const mappings = sheet.columns || preview?.columns || []
  return (
    <Modal
      title="Merge CSV or paste rows"
      width={750}
      close={dismiss}
      className="row-import"
      footer={
        <>
          {step === 'review' && (
            <Btn onClick={edit} disabled={busy}>
              Edit source
            </Btn>
          )}
          <span className="spacer" />
          <Btn onClick={dismiss} disabled={busy}>
            Cancel
          </Btn>
          {step === 'input' ? (
            <Btn
              icon={Rows3}
              className="primary"
              disabled={!sheet.text.trim()}
              onClick={() => advance('review')}
            >
              Preview rows
            </Btn>
          ) : error ? (
            <Btn onClick={() => change({})}>Refresh preview</Btn>
          ) : (
            <Btn
              icon={busy || working ? LoaderCircle : CheckCircle2}
              disabled={!valid || busy || working || !preview?.ready || !!preview.errors}
              className="primary"
              onClick={finish}
            >
              Add {preview?.ready ?? 0} {preview?.ready === 1 ? 'row' : 'rows'}
            </Btn>
          )}
        </>
      }
    >
      <p>
        Append to <b>{db.title || 'Untitled database'}</b>. Existing rows are kept. View filters may hide new
        rows.
      </p>
      {step === 'input' ? (
        <>
          <input
            type="file"
            hidden
            accept=".csv,.tsv,.txt"
            aria-label="Spreadsheet file"
            ref={selector}
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void file(f)
              e.target.value = ''
            }}
          />
          <div className="import-actions">
            <Btn icon={FileUp} className="border" onClick={() => selector.current?.click()}>
              Choose CSV or TSV
            </Btn>
            <small>UTF-8 · up to 4 MiB or 5,000 rows</small>
          </div>
          <textarea
            value={sheet.text}
            autoFocus
            rows={9}
            spellCheck={false}
            placeholder={'Paste a table here, with or without headings…'}
            aria-label="Spreadsheet data"
            onChange={(e) => change({ text: e.target.value, columns: undefined })}
          />
          <div className="import-actions">
            <label className="field-check">
              <input
                type="checkbox"
                checked={!!sheet.header}
                onChange={(e) => change({ header: e.target.checked, columns: undefined })}
              />{' '}
              First row has headings
            </label>
            <select
              aria-label="Column separator"
              value={sheet.separator}
              onChange={(e) =>
                change({ separator: e.target.value as Sheet['separator'], columns: undefined })
              }
            >
              <option value="auto">Detect separator</option>
              <option value="comma">Comma</option>
              <option value="tab">Tab</option>
              <option value="semicolon">Semicolon</option>
            </select>
          </div>
        </>
      ) : !preview ? (
        working && (
          <div className="import-actions">
            <LoaderCircle size={18} className="spin" />
            Checking the data…
          </div>
        )
      ) : (
        <>
          <div className="import-actions import-summary">
            <b>
              {preview.rows} {preview.rows === 1 ? 'row' : 'rows'}
            </b>
            <span>·</span>
            <span>
              {preview.headers.length} {preview.headers.length === 1 ? 'column' : 'columns'}
            </span>
            <span>·</span>
            <span>
              {preview.duplicates} repeated {preview.duplicates === 1 ? 'title' : 'titles'}
            </span>
            {working && <LoaderCircle size={16} className="spin" />}
          </div>
          <div className="import-actions">
            <label className="field-check">
              <input
                type="checkbox"
                checked={!!sheet.skip_duplicate_titles}
                onChange={(e) => change({ skip_duplicate_titles: e.target.checked })}
              />{' '}
              Skip repeated titles
            </label>
            <label className="field-check">
              <input
                type="checkbox"
                checked={!!sheet.day_first}
                onChange={(e) => change({ day_first: e.target.checked })}
              />{' '}
              Allow DD/MM/YYYY dates
            </label>
          </div>
          <div className="map-head">
            <b>Source</b>
            <b>Folio property</b>
            <b>Sample value</b>
          </div>
          <div className="column-map">
            {preview.headers.map((header, i) => {
              const entry = mappings[i]
              const value = typeof entry === 'string' ? 'to:' + entry : entry ? 'new' : 'skip'
              return (
                <div key={i} className="map-row">
                  <span className="truncate" title={header}>
                    {header}
                  </span>
                  <select
                    aria-label={'Map column ' + (i + 1)}
                    value={value}
                    disabled={busy}
                    onChange={(e) => {
                      const v = e.target.value
                      column(
                        i,
                        v === 'skip' ? null : v === 'new' ? { name: header, type: 'text' } : v.slice(3),
                      )
                    }}
                  >
                    <option value="skip">Skip</option>
                    <option value="new">+ New property</option>
                    {preview.destinations.map((n) => (
                      <option key={n} value={'to:' + n}>
                        {n}
                        {n === db.db?.title ? ' · title' : ''}
                      </option>
                    ))}
                  </select>
                  <span className="truncate" title={preview.samples[0]?.values[i]}>
                    {preview.samples[0]?.values[i] || '—'}
                  </span>
                  {entry && typeof entry === 'object' && (
                    <div className="create-field">
                      <input
                        aria-label={'New property ' + (i + 1)}
                        value={entry.name}
                        onChange={(e) => column(i, { ...entry, name: e.target.value })}
                      />
                      <select
                        aria-label={'Property type ' + (i + 1)}
                        value={entry.type}
                        onChange={(e) => column(i, { ...entry, type: e.target.value as typeof entry.type })}
                      >
                        {types.map((t) => (
                          <option key={t} value={t}>
                            {t.replace('_', ' ')}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
          {preview.ignored.length > 0 && (
            <p className="mapping-note">Skipped columns · {preview.ignored.join(', ')}</p>
          )}
          {preview.added.length > 0 && (
            <p className="mapping-note">New properties · {preview.added.join(', ')}</p>
          )}
          {preview.rules > 0 && (
            <p className="mapping-note">Enabled database rules will run on these rows.</p>
          )}
          {!!preview.errors && (
            <div className="import-errors" role="alert">
              <b>
                Check {preview.errors} {preview.errors === 1 ? 'issue' : 'issues'} before adding rows
              </b>
              {preview.problems.map((p, i) => (
                <div key={i}>{p}</div>
              ))}
              {preview.errors > preview.problems.length && (
                <div>Plus {preview.errors - preview.problems.length} more</div>
              )}
            </div>
          )}
          <details open className="import-preview">
            <summary>
              Preview · first {preview.samples.length} {preview.samples.length === 1 ? 'row' : 'rows'}
            </summary>
            <div>
              <table>
                <thead>
                  <tr>
                    <th>Row</th>
                    {mappings.map((a, i) => a && <th key={i}>{typeof a === 'string' ? a : a.name}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {preview.samples.map((row) => (
                    <tr
                      key={row.row}
                      className={
                        row.invalid ? 'danger' : row.duplicate && sheet.skip_duplicate_titles ? 'omit' : ''
                      }
                    >
                      <td>
                        {row.row}
                        {row.duplicate ? ' · repeat' : ''}
                      </td>
                      {mappings.map(
                        (entry, i) =>
                          entry && (
                            <td title={row.values[i]} key={i}>
                              {row.values[i] || '—'}
                            </td>
                          ),
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
      {error && (
        <p className="danger" role="alert">
          {error}
        </p>
      )}
    </Modal>
  )
}
