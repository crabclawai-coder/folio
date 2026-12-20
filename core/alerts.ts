import type { Workspace } from './store'
import { reminders } from './mentions'
export function reminderAlerts(db: Workspace, enable?: boolean, clock = Date.now()) {
  if (enable === true) db.exec("INSERT OR IGNORE INTO meta VALUES('desktopReminders',?)", String(clock))
  if (enable === false) db.exec("DELETE FROM meta WHERE key='desktopReminders'")
  return Number(db.one("SELECT value FROM meta WHERE key='desktopReminders'")?.value) || 0
}
export function checkAlerts(db: Workspace, notify: (count: number) => void, clock = Date.now()) {
  const since = reminderAlerts(db)
  if (!since || clock <= since) return
  const due = reminders(db.list(), false, clock).filter((r) => Date.parse(r.time) > since)
  if (due.length) notify(due.length)
  db.exec("UPDATE meta SET value=? WHERE key='desktopReminders' AND value=?", String(clock), String(since))
}
