import { isDeepStrictEqual as same } from 'node:util'
import type { Page, Block } from './types'
import { walkBlocks } from './blocks'

// A connector returns fresh block IDs. Strip only the block handle itself.
// Table cells, links, mentions and other structured data can have meaningful IDs.
function shape(blocks: Block[]) {
  const copy = structuredClone(blocks)
  walkBlocks(copy, (b) => {
    delete b.id
  })
  return copy
}
// The importer now makes date mentions clickable. A date label that was
// previously ordinary text is the same visual block. Keep its existing handle.
function normalDateContent(raw: any): any {
  if (Array.isArray(raw)) {
    const out: any[] = []
    for (const item of raw) {
      const parts = item?.type === 'link' && item.href?.startsWith('folio://date/') ? item.content : [item]
      for (const part of parts) {
        const current = normalDateContent(part),
          prior = out.at(-1)
        if (prior?.type === 'text' && current?.type === 'text' && same(prior.styles, current.styles))
          prior.text += current.text
        else out.push(current)
      }
    }
    return out
  }
  if (!raw || typeof raw !== 'object') return raw
  const copy = { ...raw }
  for (const key of ['cells', 'content', 'rows']) if (copy[key]) copy[key] = normalDateContent(copy[key])
  return copy
}
export function alignSourceBlocks(before: Block[], after: Block[]) {
  if (same(shape(before), shape(after))) return before
  const key = ({ id, children, ...b }: Block) => JSON.stringify(normalDateContent(b))
  const pool = new Map<string, string[]>()
  walkBlocks(before, (b) => {
    const k = key(b)
    if (b.id) pool.set(k, [...(pool.get(k) ?? []), b.id])
  })
  const result = structuredClone(after)
  walkBlocks(result, (b) => {
    const previous = pool.get(key(b))?.shift()
    if (previous) b.id = previous
  })
  return result
}
const fields = ['db', 'title', 'icon', 'cover', 'props', 'wide', 'small', 'titleLinks', 'meeting'] as const
function equivalent(a: Page, b: Page) {
  return (
    a.id === b.id &&
    a.kind === b.kind &&
    a.parent === b.parent &&
    a.source === b.source &&
    fields.every((k) => same(a[k], b[k])) &&
    same(shape(a.blocks), shape(b.blocks))
  )
}
/** A second import may follow earlier import-only revisions. A matching, independently
 * rebuilt baseline is required in that case. Local work always takes precedence. */
export function planSourceChange(
  original: Page,
  fresh: Page,
  baseline: Page | undefined,
  locallyEdited: boolean,
  copyEditTimes = false,
) {
  if (
    !fresh.source?.startsWith('https://app.notion.com/p/') ||
    original.id !== fresh.id ||
    original.source !== fresh.source ||
    original.kind !== fresh.kind ||
    (baseline &&
      (baseline.id !== original.id ||
        baseline.source !== original.source ||
        baseline.kind !== original.kind ||
        baseline.parent !== fresh.parent))
  )
    throw Error('Import identity has changed')
  const candidate = { ...original }
  const changes: string[] = []
  for (const key of fields)
    if (!same(original[key], fresh[key])) {
      changes.push(key)
      Object.assign(candidate, { [key]: fresh[key] })
    }
  candidate.blocks = alignSourceBlocks(original.blocks, fresh.blocks)
  if (candidate.blocks !== original.blocks) changes.push('bodies')
  if (!fresh.db && (changes.length || copyEditTimes) && fresh.updated !== original.updated) {
    if (!Number.isFinite(Date.parse(fresh.updated))) throw Error('Invalid source edit time')
    candidate.updated = fresh.updated
    changes.push('updated')
  }
  if (!changes.length) return { status: 'same' as const }
  if (
    locallyEdited ||
    original.locked ||
    original.trashed ||
    original.updatedBy !== 'Notion' ||
    original.parent !== fresh.parent
  ) {
    return { status: baseline && equivalent(fresh, baseline) ? ('local' as const) : ('conflict' as const) }
  }
  if (baseline ? !equivalent(original, baseline) : original.rev !== 1)
    throw Error('Current contents do not match the earlier unedited import')
  return { status: 'change' as const, page: candidate, changes }
}
