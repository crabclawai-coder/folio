import { execFileSync } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { blockInLink, isPageLink, linkedUrl, sourceView } from './types'
import { type Workspace } from './store'
import { locateBlock } from './content'
export const destinations = ['current', 'tab', 'window'] as const
type Destination = (typeof destinations)[number]
export function launchUrl(url: string, destination: Destination = 'current') {
  if (!isPageLink(url) || !destinations.includes(destination))
    throw Error('Choose a Folio page, tab or window')
  return destination === 'current' ? url : url.replace('folio://page/', 'folio://' + destination + '/')
}
export function parseLaunch(href: string) {
  if (typeof href !== 'string') return
  const target = href.match(/^folio:\/\/(page|window|tab)\//)?.[1]
  if (!target) return
  const url = href.replace(/^folio:\/\/(window|tab)\//, 'folio://page/')
  if (!isPageLink(url)) return
  return { url, destination: target === 'page' ? 'current' : target }
}
export function launchPage(url: string, destination: Destination = 'current') {
  if (process.env.FOLIO_HOME || process.platform !== 'darwin')
    throw Error('Opening the desktop is available only in the installed Mac workspace')
  const app = join(homedir(), 'Applications', 'Folio.app')
  if (!existsSync(join(app, 'Contents', 'MacOS', 'Folio'))) throw Error('Install the Folio desktop app first')
  execFileSync('/usr/bin/open', ['-a', app, launchUrl(url, destination)], { timeout: 15000, stdio: 'pipe' })
}
export function pageTarget(db: Workspace, a: { id: string; block_id?: string; view_id?: string }) {
  const page = db.get(a.id)
  const focus = blockInLink(a.id)
  const view = sourceView(a.id, page.db)
  if (a.block_id && focus && a.block_id !== focus) throw Error('Choose a single block')
  if (a.view_id && view && a.view_id !== view) throw Error('Choose one saved view')
  const requested = a.view_id || view
  if ((a.id.includes('?v=') && !view) || (requested && !page.db?.views.some((v) => v.id === requested)))
    throw Error('The saved view is missing from this database')
  const block = a.block_id || focus
  if (block) locateBlock(page.blocks, block)
  const url = linkedUrl(page.id, requested, block)
  if (!isPageLink(url)) throw Error('The page cannot be opened with this link')
  return { id: page.id, title: page.title, rev: page.rev, url }
}
