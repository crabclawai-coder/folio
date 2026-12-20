import { blocksText } from './blocks'
import type { Workspace } from './store'
import { pageUrl, type Summary, type Page } from './types'

export const locations = ['chat', 'page', 'meeting'] as const
export type SkillLocation = (typeof locations)[number]
export type SkillOptions = {
  description: string
  locations: SkillLocation[]
  enabled: boolean
  connected: boolean
}
export type SkillPick = { id: string; rev: number }
export function skillText(p: Page) {
  if (p.kind !== 'page') throw Error('Use an ordinary page for a skill.')
  if (!p.title.trim()) throw Error('Give the skill page a title.')
  const text = blocksText(p.blocks, true).trim()
  if (!text || !/[\p{L}\p{N}]/u.test(text)) throw Error('Write instructions on the page first.')
  if (text.length > 6000) throw Error('Shorten the instructions to 6,000 characters or fewer.')
  return text
}
export function skillSettings(p: Page, next: SkillOptions) {
  if (!next || typeof next.enabled !== 'boolean' || typeof next.connected !== 'boolean')
    throw Error('Choose enabled and connected settings.')
  if (typeof next.description !== 'string' || next.description.length > 300)
    throw Error('Keep the description within 300 characters.')
  if (
    !Array.isArray(next.locations) ||
    !next.locations.length ||
    next.locations.some((k) => !locations.includes(k))
  )
    throw Error('Choose at least one place for this skill.')
  if (next.enabled) skillText(p)
  return {
    description: next.description.trim(),
    locations: [...new Set(next.locations)],
    enabled: next.enabled,
    connected: next.connected,
  }
}
export function locationOf(p?: Pick<Summary, 'kind' | 'meeting'> | null): SkillLocation {
  return !p ? 'chat' : p.kind === 'meeting' || p.meeting ? 'meeting' : 'page'
}
export function skillSummary(p: Page | Summary) {
  return { id: p.id, url: pageUrl(p.id), title: p.title, rev: p.rev, updated: p.updated, ...p.skill }
}
export function readSkill(db: Workspace, pick: SkillPick, connected: boolean) {
  const p = db.get(pick.id)
  if (!p.skill?.enabled || (connected && !p.skill.connected))
    throw Error('Choose an enabled Folio skill available here.')
  if (pick.rev !== p.rev) throw Error('The skill changed. Review it again before use.')
  return { ...skillSummary(p), instructions: skillText(p) }
}
// An explicit skill selection can supply a writing brief only. These are never
// executable commands or filesystem skills. Pages in search results are only sources.
export function userBrief(question: string, skill?: ReturnType<typeof readSkill>) {
  if (!skill && !question.trim()) throw Error('Please enter a question')
  if (question.length > 8000) throw Error('Choose up to 8,000 characters for the question and selection.')
  return [
    skill ? 'Selected writing brief from ' + skill.title.slice(0, 160) + '\n' + skill.instructions : '',
    question ? 'User request\n' + question : '',
  ]
    .filter(Boolean)
    .join('\n\n')
}
