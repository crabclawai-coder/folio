import type { FileText, Reference } from './documentKinds'
import { blocksText } from './blocks'
import { type Workspace } from './store'
import { linkedUrl, stringValue, taskState, sourceView, type Page, type View } from './types'
const ignored = new Set(
  'the you your are from where what does our with can how this for tell about write and was who summarise please which how that some find have all any list has did here they would could should would page tell their these count using need local'.split(
    ' ',
  ),
)
export function keywords(query: string) {
  const words = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  return [...new Set(words.filter((w) => (w.length >= 3 || /^\d+$/.test(w)) && !ignored.has(w)))].slice(0, 18)
}
const score = (raw: string, terms: string[]) => {
  const lower = raw.toLowerCase()
  return terms.reduce((n, k) => n + (lower.includes(k) ? 1 : 0), 0)
}
// Keep the opening for context, then select windows across the whole page and put them back in document order.
export function excerpt(text: string, terms: string[], limit: number) {
  if (text.length <= limit) return text
  const size = Math.max(240, Math.min(1200, Math.floor(limit / 5)))
  const windows: { start: number; text: string; rank: number }[] = []
  for (let start = 0; start < text.length; start += size) {
    const part = text.slice(start, start + size)
    windows.push({
      start,
      text: part,
      rank: score(text.slice(Math.max(0, start - 60), start + size + 60), terms) + (start === 0 ? 100 : 0),
    })
  }
  const count = Math.max(1, Math.floor((limit - 48) / (size + 6)))
  const matches = windows.filter((w) => w.rank > 0)
  const selected =
    matches.length <= 1
      ? Array.from(
          { length: Math.min(count, windows.length) },
          (_, i) => windows[Math.round((i * (windows.length - 1)) / Math.max(1, count - 1))],
        )
      : windows
          .sort((a, b) => b.rank - a.rank || a.start - b.start)
          .slice(0, count)
          .sort((a, b) => a.start - b.start)
  return ('[Selected excerpts]\n' + selected.map((w) => w.text).join('\n[…]\n')).slice(0, limit)
}
function databaseExcerpt(
  db: Workspace,
  p: Page,
  terms: string[],
  limit: number,
  source: Reference,
  view?: View,
) {
  const config = p.db!
  const cells = config.fields.filter((f) => !view?.visible || view.visible.includes(f.name))
  const status = cells.find((f) => f.type === 'status')
  const group = view?.group,
    hidden = view?.hiddenGroups
  const rows = db.query(p.id, view ?? {}, '', 0, Number.MAX_SAFE_INTEGER).rows.filter((r) => {
    if (!group || !hidden?.length || !['board', 'table', 'list'].includes(view!.type)) return true
    const v = r.properties[group]
    return (Array.isArray(v) && v.length ? v : [stringValue(v)]).some((k) => !hidden.includes(k))
  })
  const counts = new Map<string, number>()
  const sums = new Map<string, number>()
  const linkedNames = new Map<string, string>()
  function display(ids: string[]) {
    return ids.map((id) => {
      if (!linkedNames.has(id)) linkedNames.set(id, db.summary(id)?.title || 'Linked row')
      return linkedNames.get(id)
    })
  }
  let done = 0
  const ranked = rows
    .map((row, i) => {
      if (status) {
        const name = stringValue(row.properties[status.name]) || 'Empty'
        counts.set(name, (counts.get(name) ?? 0) + 1)
        if (taskState({ props: row.properties }, config).done) done++
      }
      const values: Record<string, unknown> = Object.create(null)
      for (const f of cells) {
        const v = row.properties[f.name]
        if (v == null || v === '' || (Array.isArray(v) && !v.length)) continue
        if (f.type === 'number' && typeof v === 'number' && Number.isFinite(v))
          sums.set(f.name, (sums.get(f.name) ?? 0) + v)
        values[f.name] =
          f.type === 'relation' && Array.isArray(v)
            ? display(v)
            : f.type === 'files' && Array.isArray(v)
              ? v.map((x) => x.split('/').at(-1))
              : v
      }
      const fields = JSON.stringify(values)
      return {
        row,
        i,
        body: row.title + ' ' + fields,
        rank: score(row.title, terms) * 2 + score(fields, terms),
      }
    })
    .sort((a, b) => b.rank - a.rank || a.i - b.i)
  const scope = view ? 'Saved view ' + JSON.stringify(view.name.slice(0, 130)) : 'Whole database'
  const header =
    scope +
    ', ' +
    rows.length +
    (rows.length === 1 ? ' row.' : ' rows.') +
    ' Template rows excluded.' +
    (status
      ? ' By ' +
        status.name +
        ' ' +
        JSON.stringify(Object.fromEntries(counts)) +
        ' (' +
        (rows.length - done) +
        ' open, ' +
        done +
        ' completed).'
      : '') +
    (sums.size
      ? ' Sums for these rows ' +
        JSON.stringify(
          Object.fromEntries(
            [...sums.entries()].slice(0, 10).map(([k, n]) => [k, Number(n.toPrecision(14))]),
          ),
        ) +
        '.'
      : '')
  const cap = Math.max(620, Math.floor(limit / 4))
  let text =
    (header.length > cap ? header.slice(0, cap - 18) + '… [summary cut]' : header) +
    '\nRow excerpts in relevance order. This list may be incomplete.\n'
  source.count = rows.length
  source.rows = []
  for (const { row, body } of ranked) {
    const prefix = 'Row ' + (source.rows.length + 1) + ' · '
    const item = prefix + excerpt(body, terms, Math.max(460, Math.min(2200, Math.floor(limit / 5)))) + '\n'
    if (text.length + item.length > limit || source.rows.length >= 100) break
    text += item
    source.rows.push({ id: row.id, title: row.title.slice(0, 180), rev: row.rev })
  }
  source.notice =
    rows.length +
    ' ' +
    (rows.length === 1 ? 'row' : 'rows') +
    ' in total · ' +
    source.rows.length +
    ' included' +
    (view ? ' · Saved view' : '')
  return text.slice(0, limit)
}

export function resolveSource(db: Workspace, input: string) {
  const p = db.get(input)
  const viewId = sourceView(input, p.db)
  const view = viewId ? p.db?.views.find((v) => v.id === viewId) : undefined
  if (/[?&]v=/i.test(input) || /^view:\/\//i.test(input)) {
    const requested = input.match(/[?&]v=([\w-]+)/i)?.[1] || input.match(/^view:\/\/([\w-]+)/i)?.[1]
    const clean = (s: string) => s.toLowerCase().replaceAll('-', '')
    if (!view || !requested || clean(view.id) !== clean(requested))
      throw Error('The saved view is unavailable. Choose another source.')
  }
  return { p, view, key: view ? linkedUrl(p.id, view.id) : p.id }
}
export function collectContext(
  db: Workspace,
  question: string,
  ids: string[] = [],
  workspace = false,
  files: FileText[] = [],
) {
  if (files.length > 4 || ids.length + files.length > 8)
    throw Error('Choose up to eight sources, including up to four files.')
  const terms = keywords(question)
  const found = new Set(ids.map((id) => resolveSource(db, id).key))
  if (workspace) {
    const scores = new Map<string, number>()
    const search = (term: string, weight: number) => {
      db.search(term, 36).forEach((p, i) =>
        scores.set(p.id, (scores.get(p.id) || 0) + weight * (1 + 1 / (i + 1))),
      )
    }
    if (terms.length > 1) search(terms.join(' '), 3)
    for (const term of terms.slice(0, 10)) search(term, 1)
    for (const [id] of [...scores].sort((a, b) => b[1] - a[1]).slice(0, 5)) found.add(id)
  }
  const pages = [...found].slice(0, 8 - files.length).map((id) => resolveSource(db, id))
  const cap = Math.floor(24000 / Math.max(1, pages.length + files.length))
  const sources: Reference[] = []
  const material = pages.map(({ p, view, key }, i) => {
    const title = view ? (p.title || 'Untitled database') + ' / ' + view.name : p.title
    const name = '[' + (i + 1) + '] ' + title.slice(0, 300) + '\n'
    const source: Reference = {
      id: p.id,
      title,
      revision: p.rev,
      ...(view ? { view: view.id, url: key } : {}),
    }
    sources.push(source)
    // A selected view supplies its matched rows only, without the wider database notes.
    const raw = view ? '' : JSON.stringify(p.props) + '\n' + blocksText(p.blocks, true)
    const body = excerpt(raw, terms, p.db ? Math.floor(cap / 4) : cap - name.length)
    const extra = p.db
      ? '\n' + databaseExcerpt(db, p, terms, cap - body.length - name.length - 1, source, view)
      : ''
    return name + body + extra
  })
  for (const f of files) {
    const head =
      '[' +
      (sources.length + 1) +
      '] Attachment ' +
      f.title.slice(0, 300) +
      '\n' +
      (f.notice ? f.notice + '\n' : '')
    sources.push({ id: f.parent, title: f.title, file_id: f.file_id, url: f.url, notice: f.notice })
    material.push(head + excerpt(f.text, terms, cap - head.length))
  }
  return { sources, material }
}
