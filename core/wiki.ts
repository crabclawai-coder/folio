import { checkedDate } from './dates'
import { today, type Page, type Summary } from './types'

export type PageReview = {
  wiki?: boolean
  owner?: string
  checked?: string
  through?: string
  changed?: string
}
export type ReviewChange = {
  wiki?: boolean
  owner?: string
  action?: 'verify' | 'remove'
  through?: string
}
export const reviewStates = ['unverified', 'verified', 'changed', 'expired'] as const
export type ReviewState = (typeof reviewStates)[number]
export const reviewLabels: Record<ReviewState, string> = {
  verified: 'Verified',
  changed: 'Edited since review',
  expired: 'Expired',
  unverified: 'Unverified',
}
type Entry = Pick<Page, 'review'>
export function reviewState(page?: Entry, day?: string): ReviewState {
  const r = page?.review
  if (!r?.checked) return 'unverified'
  if (r.changed) return 'changed'
  if (r.through && r.through < (day ?? today())) return 'expired'
  return 'verified'
}
export function reviewDue(page: Entry) {
  const status = reviewState(page)
  return status === 'expired' || status === 'changed'
}
export function reviewOwner(page: Entry, current: string) {
  return page.review?.owner || current || 'Me'
}
export function setReview(page: Page, change: ReviewChange, at = new Date()): PageReview | undefined {
  if (!change || !['wiki', 'action', 'owner'].some((k) => Object.hasOwn(change, k)))
    throw Error('Choose a review action, owner or wiki setting.')
  const review = { ...page.review }
  if (change.wiki !== undefined) {
    if (typeof change.wiki !== 'boolean' || (change.wiki && page.kind !== 'page'))
      throw Error('Choose an ordinary page for a wiki.')
    if (change.wiki) review.wiki = true
    else delete review.wiki
  }
  if (change.owner !== undefined) {
    if (typeof change.owner !== 'string' || change.owner.length > 120 || /[\u0000-\u001f]/.test(change.owner))
      throw Error('Choose a short owner name.')
    if (change.owner.trim()) review.owner = change.owner.trim()
    else delete review.owner
  }
  if (change.action === 'verify') {
    if (
      change.through !== undefined &&
      (typeof change.through !== 'string' ||
        change.through.length !== 10 ||
        checkedDate(change.through) < today(at))
    )
      throw Error('Choose today or a later date in YYYY-MM-DD format.')
    review.checked = at.toISOString()
    if (change.through) review.through = change.through
    else delete review.through
    delete review.changed
  } else {
    if (change.through !== undefined) throw Error('Verify the page to set a date.')
    if (change.action === 'remove') {
      delete review.checked
      delete review.changed
      delete review.through
    } else if (change.action !== undefined) throw Error('Choose a review action.')
  }
  return Object.keys(review).length ? review : undefined
}
// Appearance, order, comments, ownership and personal favourites never alter the reviewed text.
export function flagEditedReview(page: Page, prior: Page) {
  const r = page.review
  if (!r?.checked || r.changed || r.checked !== prior.review?.checked) return
  const keys = ['title', 'blocks', 'props', 'db', 'links', 'titleLinks'] as const
  if (
    keys.some((key) => page[key] !== prior[key] && JSON.stringify(page[key]) !== JSON.stringify(prior[key]))
  )
    page.review = { ...r, changed: page.updated }
}
export function enclosingWiki(page: Pick<Page, 'parent'>, byId: Map<string, Summary>) {
  const visited = new Set<string>()
  let parent = page.parent
  while (parent && !visited.has(parent)) {
    visited.add(parent)
    const p = byId.get(parent)
    if (!p || p.trashed) return
    if (p.review?.wiki) return p
    parent = p.parent
  }
}
export function wikiMembers(root: string, pages: Summary[]) {
  const children = new Map<string, Summary[]>()
  for (const p of pages) {
    if (p.trashed || !p.parent) continue
    if (!children.has(p.parent)) children.set(p.parent, [])
    children.get(p.parent)!.push(p)
  }
  const result: Summary[] = []
  const queue = [root],
    seen = new Set(queue)
  for (const key of queue) {
    for (const child of children.get(key) ?? []) {
      if (seen.has(child.id)) continue
      seen.add(child.id)
      result.push(child)
      queue.push(child.id)
    }
  }
  return result
}
