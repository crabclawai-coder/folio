import { checkedDate } from './dates'
import { addDays, today, type Block, type Summary, type Page } from './types'
import { walkBlocks, block } from './blocks'

export interface DateMark {
  day: string
  time?: string
  zone?: string
  alert?: string
}
export interface DateReference extends DateMark {
  block: string
  ordinal: number
  label: string
  href: string
}
export type DateEdit = {
  day?: string
  time?: string | null
  zone?: string | null
  alert?: string | null
  at?: { block: string; ordinal: number; href?: string }
}
const prefix = 'folio://date/'
export function dateHref(v: DateMark) {
  if (!/^\d{4}-\d\d-\d\d$/.test(v.day) || checkedDate(v.day) !== v.day) throw Error('Choose a valid date')
  const params = new URLSearchParams()
  if (v.time) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v.time)) throw Error('Use a time in 24-hour format')
    params.set('at', v.time)
  }
  if (v.zone) {
    if (!/^[\w.+/-]{1,55}$/.test(v.zone)) throw Error('Invalid time zone')
    try {
      new Intl.DateTimeFormat('en-GB', { timeZone: v.zone })
    } catch {
      throw Error('Unknown time zone')
    }
    params.set('zone', v.zone)
  }
  if (v.alert) {
    if (!/T.*(?:Z|[+-]\d\d:\d\d)$/.test(v.alert))
      throw Error('Include a time zone offset in the reminder time')
    checkedDate(v.alert)
    params.set('alert', new Date(v.alert).toISOString())
  }
  return prefix + v.day + (params.size ? '?' + params.toString() : '')
}
export function readDate(href?: string): DateMark | undefined {
  if (typeof href !== 'string' || !href.startsWith(prefix) || href.length > 260) return
  try {
    const u = new URL(href),
      day = u.pathname.slice(1)
    const get = (k: string) => u.searchParams.get(k) || undefined
    const v: DateMark = { day, time: get('at'), zone: get('zone'), alert: get('alert') }
    if (dateHref(v) !== href) return
    return v
  } catch {
    return
  }
}
export function dateTitle(v: DateMark) {
  return (
    new Date(v.day + 'T12:00').toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }) +
    (v.time ? ' ' + v.time : '') +
    (v.zone ? ' (' + v.zone + ')' : '')
  )
}
export function dateSpan(v: DateMark, label = dateTitle(v), styles: Record<string, unknown> = {}) {
  return {
    type: 'link' as const,
    href: dateHref(v),
    content: [{ type: 'text' as const, text: label, styles }],
  }
}
function visit(blocks: Block[], fn: (ref: DateReference, span: any) => void) {
  walkBlocks(blocks, (b) => {
    if (!b.id || !b.content) return
    let ordinal = 0
    const scan = (spans: any) => {
      if (Array.isArray(spans)) {
        for (const s of spans) scan(s)
        return
      }
      if (!spans || typeof spans !== 'object') return
      if (spans.type === 'link') {
        const v = readDate(spans.href)
        if (v)
          fn(
            {
              ...v,
              href: spans.href,
              label: (spans.content || []).map((s: any) => s.text || '').join(''),
              block: b.id!,
              ordinal: ordinal++,
            },
            spans,
          )
        return
      }
      for (const k of ['rows', 'cells', 'content']) if (spans[k]) scan(spans[k])
    }
    scan(b.content)
  })
}
export function dateReferences(blocks: Block[]) {
  const refs: DateReference[] = []
  visit(blocks, (r) => refs.push(r))
  return refs
}
export function editDate(blocks: Block[], edit: DateEdit) {
  const copy = structuredClone(blocks)
  if (!edit.at) {
    if (!edit.day) throw Error('Choose a date to add')
    const mark = {
      day: edit.day,
      time: edit.time || undefined,
      zone: edit.zone || undefined,
      alert: edit.alert || undefined,
    }
    copy.push(block('paragraph', [dateSpan(mark)]))
    return copy
  }
  const at = edit.at
  let found = false
  visit(copy, (ref, span) => {
    if (ref.block !== at.block || ref.ordinal !== at.ordinal) return
    if (found || (at.href && ref.href !== at.href))
      throw Error('The selected date changed. Open the page again.')
    const next: DateMark = {
      day: edit.day ?? ref.day,
      time: edit.time === undefined ? ref.time : edit.time || undefined,
      zone: edit.zone === undefined ? ref.zone : edit.zone || undefined,
      alert: edit.alert === undefined ? ref.alert : edit.alert || undefined,
    }
    span.href = dateHref(next)
    if (next.day !== ref.day || next.time !== ref.time || next.zone !== ref.zone) {
      span.content = dateSpan(next, dateTitle(next), span.content?.[0]?.styles).content
    }
    found = true
  })
  if (!found) throw Error('The selected date is missing. Open the page again.')
  return copy
}
export function dateOptions(query: string, initial = today()) {
  const q = query.trim().toLowerCase()
  const a = [
    { name: 'Today', day: initial },
    { name: 'Tomorrow', day: addDays(initial, 1) },
    { name: 'Yesterday', day: addDays(initial, -1) },
  ]
  const matches = a.filter((d) => d.name.toLowerCase().startsWith(q))
  if (q.length >= 2) {
    const wd = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
    const day = new Date(initial + 'T12:00').getDay()
    wd.forEach((name, index) => {
      const next = 'Next ' + name
      if (name.toLowerCase().startsWith(q) || next.toLowerCase().startsWith(q))
        matches.push({ name: next, day: addDays(initial, (index + 7 - day) % 7 || 7) })
    })
    const uk = q.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/)
    const target = uk ? [uk[3], uk[2].padStart(2, '0'), uk[1].padStart(2, '0')].join('-') : q
    if (/^\d{4}-\d\d-\d\d$/.test(target)) {
      try {
        checkedDate(target)
        matches.push({ name: dateTitle({ day: target }), day: target })
      } catch {}
    }
  }
  return matches
}
export function reminders(pages: Summary[], all = false, now = Date.now()) {
  return pages
    .filter((p) => !p.trashed && !p.template)
    .flatMap((page) => {
      const result: { page: Summary; time: string; mark?: DateReference }[] = []
      const visible = (s: string) => Number.isFinite(Date.parse(s)) && (all || Date.parse(s) <= now)
      if (page.reminder && visible(page.reminder)) result.push({ page, time: page.reminder })
      for (const mark of page.dates || [])
        if (mark.alert && visible(mark.alert)) result.push({ page, time: mark.alert, mark })
      return result
    })
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time))
}
export function markPage(p: Page, change: DateEdit) {
  if (p.locked || p.trashed) throw Error('Choose an unlocked page')
  return editDate(p.blocks, change)
}
