import { useEffect, useState } from 'react'
import { Bell, CalendarDays } from 'lucide-react'
import { readDate, dateTitle, dateHref, type DateMark, type DateEdit, reminders } from '../core/mentions'
import { today, type Summary } from '../core/types'
import { localStamp } from '../core/dates'
import { Btn, Modal, run, useApp, FieldLabel } from './common'

export function DateMention({
  detail,
}: {
  detail: {
    insert?: (v: DateMark) => void
    day?: string
    notify?: boolean
    at?: DateEdit['at']
    page?: string
  }
}) {
  const { doc, overlay, flush, reload, toast } = useApp()
  const existing = readDate(detail.at?.href)
  const [day, choose] = useState(existing?.day || detail.day || today())
  const [time, at] = useState(existing?.time || '')
  const [zone, keep] = useState(existing?.zone || '')
  const [notify, enable] = useState(!!existing?.alert || !!detail.notify)
  const [alarm, remind] = useState(existing?.alert ? localStamp(new Date(existing.alert)).slice(0, 16) : '')
  const [error, fail] = useState('')
  const [busy, work] = useState(false)
  const reference = day + 'T' + (time || '09:00')
  const close = () => overlay(null)
  const local = Intl.DateTimeFormat().resolvedOptions().timeZone
  const locked = !!doc?.locked || doc?.id !== detail.page
  const save = async () => {
    if (busy || locked) return
    fail('')
    try {
      work(true)
      const when = alarm || reference
      if (notify && (!Number.isFinite(Date.parse(when)) || localStamp(new Date(when)).slice(0, 16) !== when))
        throw Error('Choose a valid local time for the reminder')
      const alert = notify ? new Date(when).toISOString() : undefined
      const mark: DateMark = { day, time: time || undefined, zone: zone || undefined, alert }
      dateHref(mark)
      if (detail.insert) {
        detail.insert(mark)
        close()
      } else {
        if (!doc || !detail.at || !existing) throw Error('Open the date in the original page')
        await flush()
        const edit: DateEdit = {
          at: detail.at,
          day,
          time: time || null,
          zone: zone || null,
          alert: alert || null,
        }
        await run('updateDate', { id: doc.id, rev: doc.rev, edit })
        close()
        await reload()
        toast(alert ? 'Reminder saved in Folio' : 'Date updated')
      }
    } catch (e) {
      fail((e as Error).message)
    } finally {
      work(false)
    }
  }
  return (
    <Modal
      title={existing ? 'Date mention' : 'Insert date or reminder'}
      width={440}
      className="date-mention"
      close={close}
      footer={
        <>
          <Btn onClick={close}>{locked ? 'Close' : 'Cancel'}</Btn>
          {!locked && (
            <Btn className="primary" disabled={busy || !day} onClick={save}>
              {existing ? 'Save date' : 'Insert date'}
            </Btn>
          )}
        </>
      }
    >
      <div className="mention-fields">
        <FieldLabel label="Date">
          <input
            aria-label="Mention date"
            type="date"
            value={day}
            disabled={locked}
            onChange={(e) => choose(e.target.value)}
          />
        </FieldLabel>
        <FieldLabel label="Time (optional)">
          <input
            type="time"
            aria-label="Mention time"
            disabled={locked}
            value={time}
            onChange={(e) => at(e.target.value)}
          />
        </FieldLabel>
      </div>
      {existing?.zone && (
        <label className="mention-toggle">
          <input
            type="checkbox"
            checked={!!zone}
            disabled={locked}
            onChange={() => keep(zone ? '' : existing.zone!)}
          />
          Keep the source time zone · {existing.zone}
        </label>
      )}
      {day && (
        <div className="mention-sample">
          <CalendarDays size={15} />
          {dateTitle({ day, time, zone })}
        </div>
      )}
      <hr />
      <label className="mention-toggle">
        <input
          type="checkbox"
          disabled={locked}
          checked={notify}
          onChange={(e) => enable(e.target.checked)}
        />
        <Bell size={15} />
        Remind me in Folio
      </label>
      {notify && (
        <>
          <FieldLabel label={'Inbox reminder · ' + local}>
            <input
              type="datetime-local"
              aria-label="Inbox reminder"
              disabled={locked}
              value={alarm || reference}
              onChange={(e) => remind(e.target.value)}
            />
          </FieldLabel>
          <p className="muted">
            The reminder appears under Inbox → All and moves into Unread when due. This Mac shows it inside
            Folio only.
          </p>
        </>
      )}
      {locked && <p className="muted">Open the unlocked source page to change this date.</p>}
      {error && (
        <p role="alert" className="danger">
          {error}
        </p>
      )}
    </Modal>
  )
}
// Update only the visible inbox and badges. No background service or system notification.
export function useReminders(pages: Summary[], all = false) {
  const [now, tick] = useState(Date.now)
  useEffect(() => {
    const interval = window.setInterval(() => tick(Date.now()), 30000)
    return () => clearInterval(interval)
  }, [])
  return reminders(pages, all, now)
}
