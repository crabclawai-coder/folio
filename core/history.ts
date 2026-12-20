import { block, blocksText } from './blocks'
import type { Page, Values } from './types'

// Revision zero and negative revisions are read-only records of a source export.
// This keeps the live page, its existing history, links and optimistic revision unchanged.
export function sourceSnapshot(
  page: Page,
  rev: number,
  at: string,
  title: string,
  fields: Record<string, unknown>,
  markdown: string,
): Page {
  if (
    !Number.isInteger(rev) ||
    rev > 0 ||
    !Number.isFinite(Date.parse(at)) ||
    !page.source?.startsWith('https://app.notion.com/p/')
  )
    throw Error('Expected an imported page and a dated source snapshot')
  const props: Values = Object.fromEntries(
    Object.entries(fields).map(([k, v]) => [
      k,
      typeof v === 'string' || typeof v === 'boolean' || typeof v === 'number' || v === null
        ? v
        : (JSON.stringify(v) ?? null),
    ]),
  )
  return {
    id: page.id,
    kind: page.kind,
    parent: page.parent,
    rev,
    title,
    order: page.order,
    source: page.source,
    props,
    created: at,
    updated: at,
    createdBy: 'Notion',
    updatedBy: 'Notion snapshot',
    icon: '',
    cover: '',
    locked: true,
    favourite: false,
    trashed: null,
    wide: false,
    small: false,
    font: 'default',
    blocks: markdown ? [block('paragraph', markdown)] : [],
  }
}

export function versionBody(page: Page) {
  return blocksText(page.blocks, true)
}
export function versionText(page: Page, forDifference = false) {
  const propertyLines = Object.entries(page.props)
    .sort(([a], [b]) => a.localeCompare(b, 'en-GB'))
    .map(([key, value]) => key + ' · ' + (Array.isArray(value) ? value.join(', ') : String(value ?? '')))
  const sections = [propertyLines.join('\n'), versionBody(page)]
  if (page.db) {
    const schema = forDifference
      ? { ...page.db, views: page.db.views.map(({ rowOrder, ...v }) => v) }
      : page.db
    sections.push(JSON.stringify(schema, null, 2))
  }
  return sections.filter(Boolean).join('\n\n')
}
type Change = { kind: 'removed' | 'added'; line: number; text: string }
export function compareVersions(before: Page, after: Page) {
  if (before.id !== after.id) throw Error('Choose versions of the same page')
  const doc = (p: Page) => ['# ' + p.title, ...versionText(p, true).split('\n')]
  const start = doc(before),
    end = doc(after)
  let left = 0,
    right = 0
  while (left < Math.min(start.length, end.length) && start[left] === end[left]) left++
  while (
    right < Math.min(start.length, end.length) - left &&
    start[start.length - 1 - right] === end[end.length - 1 - right]
  )
    right++
  const a = start.slice(left, start.length - right),
    b = end.slice(left, end.length - right)
  const changes: Change[] = []
  let removed = 0,
    added = 0
  const remove = (i: number) => {
    changes.push({ kind: 'removed', line: left + i + 1, text: a[i] })
    removed++
  }
  const insert = (j: number) => {
    changes.push({ kind: 'added', line: left + j + 1, text: b[j] })
    added++
  }
  // Bound memory even for entire databases or very long technical notes.
  const wholeSection = (a.length + 1) * (b.length + 1) > 1200000
  if (!a.length || !b.length || wholeSection) {
    a.forEach((_, i) => remove(i))
    b.forEach((_, i) => insert(i))
  } else {
    const width = b.length + 1,
      costs = new Uint32Array((a.length + 1) * width)
    for (let i = a.length - 1; i >= 0; i--)
      for (let j = b.length - 1; j >= 0; j--) {
        const p = i * width + j
        costs[p] = a[i] === b[j] ? 1 + costs[p + width + 1] : Math.max(costs[p + width], costs[p + 1])
      }
    let i = 0,
      j = 0
    while (i < a.length || j < b.length) {
      if (i < a.length && j < b.length && a[i] === b[j]) {
        i++
        j++
        continue
      }
      const p = i * width + j
      if (j === b.length || (i < a.length && costs[p + width] >= costs[p + 1])) remove(i++)
      else insert(j++)
    }
  }
  const settings = (
    [
      'icon',
      'cover',
      'coverFocus',
      'parent',
      'font',
      'wide',
      'small',
      'favourite',
      'locked',
      'reminder',
      'review',
      'skill',
      'template',
      'trashed',
      'order',
      'links',
      'titleLinks',
    ] as const
  ).filter(
    (name) => before.rev > 0 && after.rev > 0 && JSON.stringify(before[name]) !== JSON.stringify(after[name]),
  )
  const rowOrderChanged =
    before.db?.views.some(
      (v) =>
        JSON.stringify(v.rowOrder) !== JSON.stringify(after.db?.views.find((o) => o.id === v.id)?.rowOrder),
    ) ?? false
  return {
    from: before.rev,
    to: after.rev,
    added,
    removed,
    settings,
    rowOrderChanged,
    wholeSection,
    sourceFormat: before.rev <= 0 || after.rev <= 0,
    changes,
  }
}
