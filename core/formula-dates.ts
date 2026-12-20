import { checkedDate, checkedRange, dateParts, localStamp, shiftDate } from './dates'
import { today } from './types'

function instant(input: string) {
  const start = dateParts(input).date
  const stamp = checkedDate(start)
  const d = new Date(stamp.length === 10 ? stamp + 'T00:00' : stamp)
  return d
}
function unit(name: string) {
  const key = name.toLowerCase().replace(/s$/, '')
  if (!['minute', 'hour', 'day', 'week', 'month', 'quarter', 'year'].includes(key))
    throw Error('Use minutes, hours, days, weeks, months, quarters or years.')
  return key
}
export function changeDate(s: string, amount: number, units: string) {
  if (!s) return null
  const d = instant(s)
  const n = Math.trunc(amount),
    u = unit(units)
  if (!Number.isFinite(n) || Math.abs(n) > 10000000) throw Error('Check the amount to add.')
  if (u === 'hour' || u === 'minute')
    return checkedDate(localStamp(new Date(d.getTime() + n * (u === 'hour' ? 3600000 : 60000))))
  const stamp = checkedDate(dateParts(s).date)
  if (u === 'week' || u === 'day') return checkedDate(shiftDate(stamp, n * (u === 'week' ? 7 : 1)))
  const day = d.getDate()
  d.setDate(1)
  d.setMonth(d.getMonth() + n * (u === 'year' ? 12 : u === 'quarter' ? 3 : 1))
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()))
  return checkedDate(today(d) + stamp.slice(10))
}
function dateBetween(a: string, b: string, units: string) {
  if (!a || !b) return null
  const first = instant(a),
    second = instant(b)
  const u = unit(units)
  if (u === 'minute' || u === 'hour')
    return Math.trunc((first.getTime() - second.getTime()) / (u === 'hour' ? 36e5 : 6e4))
  if (u === 'day' || u === 'week') {
    const wall = (d: Date) => d.getTime() - 6e4 * d.getTimezoneOffset()
    return Math.trunc((wall(first) - wall(second)) / (u === 'day' ? 864e5 : 6048e5))
  }
  const later = first >= second ? first : second
  const earlier = first >= second ? second : first
  let months = 12 * (later.getFullYear() - earlier.getFullYear()) + later.getMonth() - earlier.getMonth()
  if (instant(changeDate(localStamp(earlier), months, 'months')!) > later) months--
  return (first >= second ? 1 : -1) * Math.trunc(months / (u === 'year' ? 12 : u === 'quarter' ? 3 : 1))
}
function weekNumber(d: Date) {
  const day = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
  day.setUTCDate(day.getUTCDate() + 4 - (day.getUTCDay() || 7))
  return Math.ceil(((day.getTime() - Date.UTC(day.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7)
}
export function renderDate(s: string, style: string) {
  if (!s) return ''
  const date = instant(s)
  const two = (n: number) => String(n).padStart(2, '0')
  const y = date.getFullYear(),
    m = date.getMonth() + 1,
    d = date.getDate(),
    h = date.getHours(),
    hr = h % 12 || 12
  const parts: Record<string, () => string> = {
    YYYY: () => String(y),
    Y: () => String(y),
    YY: () => String(y).slice(-2),
    MMMM: () => date.toLocaleDateString('en-GB', { month: 'long' }),
    MMM: () => date.toLocaleDateString('en-GB', { month: 'short' }),
    MM: () => two(m),
    M: () => String(m),
    D: () => String(d),
    DD: () => two(d),
    dddd: () => date.toLocaleDateString('en-GB', { weekday: 'long' }),
    ddd: () => date.toLocaleDateString('en-GB', { weekday: 'short' }),
    d: () => String(date.getDay()),
    E: () => String(date.getDay() || 7),
    WW: () => two(weekNumber(date)),
    W: () => String(weekNumber(date)),
    HH: () => two(h),
    H: () => String(h),
    hh: () => two(hr),
    h: () => String(hr),
    mm: () => two(date.getMinutes()),
    m: () => String(date.getMinutes()),
    ss: () => two(date.getSeconds()),
    A: () => (h < 12 ? 'AM' : 'PM'),
    a: () => (h < 12 ? 'am' : 'pm'),
    Q: () => String(Math.floor((m - 1) / 3) + 1),
  }
  if (style.length > 300) throw Error('Date format is too long.')
  return (style || 'YYYY-MM-DD').replace(
    /\[[^\]]*\]|YYYY|YY|Y|MMMM|MMM|MM|M|DD|D|dddd|ddd|d|E|WW|W|HH|H|hh|h|mm|m|ss|A|a|Q/g,
    (key) => (key[0] === '[' ? key.slice(1, -1) : parts[key]()),
  )
}
export function dateFunction(name: string, s: string, t: string, u: string) {
  switch (name) {
    case 'today':
      return today()
    case 'now':
      return localStamp(new Date())
    case 'dateadd':
    case 'datesubtract':
      return changeDate(s, Number(t) * (name === 'dateadd' ? 1 : -1), u || 'days')
    case 'datebetween':
      return dateBetween(s, t, u || 'days')
    case 'daterange':
      return checkedRange(s + '/' + t)
    case 'datestart':
      return s ? dateParts(s).date : null
    case 'dateend':
      return s ? dateParts(s).end || dateParts(s).date : null
    case 'parsedate':
      return s ? checkedRange(s) : null
    case 'formatdate':
      return renderDate(s, t)
    case 'timestamp':
      return s ? instant(s).getTime() : null
    case 'fromtimestamp':
      return checkedDate(localStamp(new Date(Number(s))))
    case 'minute':
      return s ? instant(s).getMinutes() : null
    case 'hour':
      return s ? instant(s).getHours() : null
    case 'date':
      return s ? instant(s).getDate() : null
    case 'day':
      return s ? instant(s).getDay() || 7 : null
    case 'week':
      return s ? weekNumber(instant(s)) : null
    case 'month':
      return s ? instant(s).getMonth() + 1 : null
    case 'year':
      return s ? instant(s).getFullYear() : null
    default:
      throw Error('Unknown function ' + name)
  }
}
