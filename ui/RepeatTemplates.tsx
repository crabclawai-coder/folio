import { useState, useEffect } from 'react'
import { Btn, Modal, FieldLabel, run, useApp } from './common'
import { frequencies, nextTime, type Pattern, type Schedule } from '../core/repeat'
import { today, addDays, type Summary } from '../core/types'
const fresh = (): Pattern => ({
  start: addDays(today(), 1),
  time: '09:00',
  every: 1,
  unit: 'week',
  enabled: true,
})
export function RepeatTemplates({
  id,
  templates,
  close,
}: {
  id: string
  templates: Summary[]
  close: () => void
}) {
  const { flush, toast } = useApp()
  const [items, list] = useState<Schedule[]>()
  const [key, select] = useState(templates[0]?.id || '')
  const [p, change] = useState<Pattern>(fresh)
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const old = items?.find((s) => s.template === key)
  const choices = [
    ...templates,
    ...(items || [])
      .filter((s) => !templates.some((t) => t.id === s.template))
      .map((s) => ({ id: s.template, title: 'Missing template' })),
  ]
  useEffect(() => {
    run('schedules', { id })
      .then((rows: Schedule[]) => {
        list(rows)
        const k = templates[0]?.id || rows[0]?.template || ''
        select(k)
        change(rows.find((r) => r.template === k) || fresh())
      })
      .catch((e) => fail(e.message))
  }, [id])
  const save = async (pattern: Pattern | null) => {
    wait(true)
    fail('')
    try {
      await flush()
      await run('schedule', { id, template: key, version: old?.version || '', pattern })
      toast(!pattern ? 'Schedule removed' : p.enabled ? 'Schedule saved' : 'Schedule paused')
      close()
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  let next = ''
  try {
    next = nextTime(p, today() + 'T' + new Date().toTimeString().slice(0, 5))
  } catch {}
  return (
    <Modal
      title="Recurring templates"
      close={close}
      footer={
        <>
          {old && (
            <Btn disabled={busy} onClick={() => save(null)}>
              Remove schedule
            </Btn>
          )}
          <Btn onClick={close}>Close</Btn>
          {key && (
            <Btn
              className="primary"
              disabled={!items || busy || !next || !templates.some((t) => t.id === key)}
              onClick={() => save(p)}
            >
              Save schedule
            </Btn>
          )}
        </>
      }
    >
      <p>
        Folio makes a new page from the latest template on this Mac. After time away, you get one catch-up
        page when Folio opens.
      </p>
      {items && !key && <p>Create a template from the New menu first.</p>}
      {items && key && (
        <>
          <FieldLabel label="Template">
            <select
              value={key}
              onChange={(e) => {
                select(e.target.value)
                fail('')
                change(items.find((s) => s.template === e.target.value) || fresh())
              }}
            >
              {choices.map((t) => {
                const s = items.find((s) => s.template === t.id)
                return (
                  <option key={t.id} value={t.id}>
                    {t.title || 'Untitled'}
                    {s ? (s.enabled ? ' · ' + s.next.replace('T', ' ') : ' · Paused') : ''}
                  </option>
                )
              })}
            </select>
          </FieldLabel>
          <div className="rule">
            <FieldLabel label="Every">
              <input
                type="number"
                disabled={p.unit === 'weekday'}
                min="1"
                max="99"
                value={p.every}
                onChange={(e) => change({ ...p, every: Number(e.target.value) })}
              />
            </FieldLabel>
            <FieldLabel label="Interval">
              <select
                value={p.unit}
                onChange={(e) =>
                  change({
                    ...p,
                    unit: e.target.value as Pattern['unit'],
                    every: e.target.value === 'weekday' ? 1 : p.every,
                  })
                }
              >
                {frequencies.map((f) => (
                  <option value={f} key={f}>
                    {f}
                    {p.every > 1 ? 's' : ''}
                  </option>
                ))}
              </select>
            </FieldLabel>
          </div>
          <div className="rule">
            <FieldLabel label="Start date">
              <input type="date" value={p.start} onChange={(e) => change({ ...p, start: e.target.value })} />
            </FieldLabel>
            <FieldLabel label="Local time">
              <input type="time" value={p.time} onChange={(e) => change({ ...p, time: e.target.value })} />
            </FieldLabel>
          </div>
          <label>
            <input
              type="checkbox"
              checked={p.enabled}
              onChange={(e) => change({ ...p, enabled: e.target.checked })}
            />{' '}
            Repeat automatically
          </label>
          <p>
            {!next
              ? 'Check the dates and interval.'
              : p.enabled
                ? 'Next page · ' + next.replace('T', ' ')
                : 'Paused'}
          </p>
          {old?.last && <p>Last created · {old.last.replace('T', ' ')}</p>}
          {old?.error && <p className="danger">Paused · {old.error}</p>}
        </>
      )}
      {error && <p className="danger">{error}</p>}
    </Modal>
  )
}
