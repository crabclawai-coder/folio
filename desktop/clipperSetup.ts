import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, lstatSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import manifest from './clipper/manifest.json'
const support = join(homedir(), 'Library', 'Application Support')
const folio = join(support, 'Folio')
const browsers = {
  Chrome: 'Google/Chrome',
  Chromium: 'Chromium',
  'Chrome for Testing': 'Google/ChromeForTesting',
}
const extensionId = createHash('sha256')
  .update(Buffer.from(manifest.key, 'base64'))
  .digest('hex')
  .slice(0, 32)
  .replace(/[0-9a-f]/g, (ch) => String.fromCharCode(97 + Number.parseInt(ch, 16)))
export function clipperLocation() {
  const path = join(folio, 'Web Clipper')
  const host = join(folio, 'Bridge', 'clip-host')
  return {
    path,
    host,
    id: extensionId,
    available: existsSync(join(path, '.folio-extension')) && existsSync(host),
  }
}
export function connectClipper(browser: string) {
  if (!Object.hasOwn(browsers, browser)) throw Error('Choose Chrome or Chromium.')
  const { available, id, host, path } = clipperLocation()
  if (!available) throw Error('Install the Folio Web Clipper files with the local installer first.')
  const target = process.env.FOLIO_HOME
    ? join(process.env.FOLIO_HOME, 'Test Browser')
    : join(support, browsers[browser as keyof typeof browsers])
  const folder = join(target, 'NativeMessagingHosts')
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const current = join(folder, 'uk.folio.clipper.json')
  const item =
    JSON.stringify(
      {
        name: 'uk.folio.clipper',
        description: 'Review a web page in Folio on this Mac',
        path: host,
        type: 'stdio',
        allowed_origins: ['chrome-extension://' + id + '/'],
      },
      null,
      2,
    ) + '\n'
  if (existsSync(current)) {
    if (!lstatSync(current).isFile() || readFileSync(current, 'utf8') !== item)
      throw Error('There is already a different clipper registration. It was left unchanged.')
  } else writeFileSync(current, item, { flag: 'wx', mode: 0o600 })
  return path
}
