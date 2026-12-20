import { createHash, verify } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { join, dirname, basename, resolve } from 'node:path'
import fs from 'node:fs'
import { key } from './release-key.json'

// Electron normally treats app.asar as a directory. Updates require the original bytes.
const raw: typeof fs = process.versions.electron ? require('original-fs') : fs
const io = raw.promises
const exec = promisify(execFile)
const repo = 'https://github.com/crabclawai-coder/folio/releases/'
const maxSize = 300 * 1024 * 1024
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
export type Asset = { name: string; size: number; sha256: string }
export type Release = { version: string; notes: string; assets: Asset[] }
export type Staged = { directory: string; bundle: string; target: string; fingerprint: string }
const versionPattern = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/
export function newer(next: string, now: string) {
  if (!versionPattern.test(next) || !versionPattern.test(now)) throw Error('Invalid release version.')
  const a = next.split('.').map(Number),
    b = now.split('.').map(Number)
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]
  return false
}
export function readRelease(bytes: Buffer, publicKey = key): Release {
  const { payload, signature } = JSON.parse(bytes.toString())
  if (
    typeof payload !== 'string' ||
    typeof signature !== 'string' ||
    !verify(null, Buffer.from(payload), publicKey, Buffer.from(signature, 'base64'))
  )
    throw Error('Folio could not verify the release signature.')
  const r: Release = JSON.parse(payload)
  if (
    !versionPattern.test(r.version) ||
    typeof r.notes !== 'string' ||
    r.notes.length > 3000 ||
    !Array.isArray(r.assets) ||
    !r.assets.length ||
    r.assets.length > 100 ||
    r.assets.some(
      (a) =>
        !Number.isSafeInteger(a.size) ||
        a.size < 1 ||
        a.size > maxSize ||
        !/^[a-f0-9]{64}$/.test(a.sha256) ||
        !/^Folio-[A-Za-z0-9.-]+\.zip$/.test(a.name),
    )
  )
    throw Error('Invalid release details.')
  return r
}
export function choose(r: Release, current: string, full = false) {
  if (!newer(r.version, current)) return
  const base = r.version + '-mac-arm64.zip'
  const complete = r.assets.find((a) => a.name === 'Folio-' + base)
  const patch = r.assets.find((a) => a.name === 'Folio-Patch-' + current + '-to-' + base)
  if (!complete) throw Error('This release has no Apple silicon app.')
  return !full && patch && patch.size < complete.size ? patch : complete
}
export async function download(
  url: string,
  limit: number,
  signal: AbortSignal,
  progress?: (n: number) => void,
) {
  for (let i = 0; i < 5; i++) {
    const u = new URL(url)
    if (
      u.protocol !== 'https:' ||
      u.username ||
      u.password ||
      u.port ||
      !['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'].includes(
        u.hostname,
      )
    )
      throw Error('Unexpected release host.')
    const response = await fetch(url, { redirect: 'manual', signal, credentials: 'omit', cache: 'no-store' })
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location')
      await response.body?.cancel()
      if (!location) break
      url = new URL(location, u).href
      continue
    }
    if (!response.ok || !response.body) throw Error('GitHub could not provide the release. Try again later.')
    const reader = response.body.getReader()
    let total = 0
    const buffers: Buffer[] = []
    try {
      for (;;) {
        const result = await reader.read()
        if (result.done) break
        total += result.value.length
        if (total > limit) throw Error('Unexpected update size.')
        buffers.push(Buffer.from(result.value))
        progress?.(total)
      }
      return Buffer.concat(buffers)
    } finally {
      await reader.cancel().catch(() => {})
    }
  }
  throw Error('Invalid GitHub redirect.')
}
export async function checkRelease() {
  return readRelease(
    await download(repo + 'latest/download/folio-updates.json', 65536, AbortSignal.timeout(20000)),
  )
}
export function verifyAsset(bytes: Buffer, asset: Asset) {
  if (bytes.length !== asset.size || hash(bytes) !== asset.sha256)
    throw Error('The download did not match the signed release. Your app is unchanged.')
}
async function index(root: string) {
  const entries: Record<string, string> = Object.create(null)
  async function walk(path: string) {
    const dir = join(root, path)
    for (const name of (await io.readdir(dir)).sort()) {
      const file = join(path, name),
        absolute = join(root, file)
      const meta = await io.lstat(absolute)
      if (meta.isSymbolicLink()) {
        const link = await io.readlink(absolute)
        if (!resolve(dirname(absolute), link).startsWith(root + '/')) throw Error('Unexpected app link.')
        entries[file] = 'link:' + link
      } else if (meta.isDirectory()) {
        entries[file] = 'directory'
        await walk(file)
      } else if (meta.isFile()) entries[file] = hash(await io.readFile(absolute))
      else throw Error('Invalid bundle contents.')
    }
  }
  if (!(await io.lstat(root)).isDirectory()) throw Error('Unexpected application path.')
  await walk('')
  return entries
}
function match(found: Record<string, string>, expected: Record<string, string>) {
  if (
    Object.keys(found).length !== Object.keys(expected).length ||
    Object.keys(found).some((k) => found[k] !== expected[k])
  )
    throw Error('This app differs from the patch base. Choose the full download instead.')
}
async function checkApp(bundle: string, version: string) {
  const plist = join(bundle, 'Contents/Info.plist')
  const field = async (name: string) =>
    (await exec('/usr/bin/plutil', ['-extract', name, 'raw', '-o', '-', plist])).stdout.trim()
  if (
    (await field('CFBundleIdentifier')) !== 'uk.folio.localworkspace' ||
    (await field('CFBundleShortVersionString')) !== version
  )
    throw Error('The app identity or version does not match.')
  await exec('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle])
}
async function patchApp(folder: string, app: string, output: string, current: string, target: string) {
  const res = join(folder, 'Update Folio to ' + target + '.app', 'Contents', 'Resources')
  const plan = JSON.parse(await io.readFile(join(res, 'plan.json'), 'utf8'))
  const blocks = await io.readFile(join(res, 'blocks'))
  if (plan.source !== current || plan.target !== target || hash(blocks) !== plan.digest)
    throw Error('Invalid patch data.')
  match(await index(app), plan.before)
  await exec('/usr/bin/ditto', [app, output])
  match(await index(output), plan.before)
  let offset = 0
  for (const edit of plan.edits) {
    const path = join(output, edit.path)
    if (
      !path.startsWith(output + '/') ||
      !Object.hasOwn(plan.after, edit.path) ||
      !Number.isSafeInteger(edit.size) ||
      edit.size < 0 ||
      edit.size > maxSize
    )
      throw Error('Invalid patch instructions.')
    const data = Buffer.alloc(edit.size)
    if (Object.hasOwn(plan.before, edit.path)) (await io.readFile(path)).copy(data)
    for (const { offset: start, size } of edit.chunks) {
      blocks.copy(data, start, offset, offset + size)
      offset += size
    }
    if (hash(data) !== plan.after[edit.path]) throw Error('A patched file failed verification.')
    const temp = path + '.folio-tmp'
    await io.writeFile(temp, data, { mode: edit.mode & 0o777, flag: 'wx' })
    await io.chmod(temp, edit.mode & 0o777)
    await io.rename(temp, path)
  }
  if (offset !== blocks.length) throw Error('Unexpected patch length.')
  match(await index(output), plan.after)
}
export async function stageUpdate(
  root: string,
  app: string,
  current: string,
  r: Release,
  asset: Asset,
  signal: AbortSignal,
  progress: (n: number) => void,
) {
  if (!newer(r.version, current) || !r.assets.includes(asset)) throw Error('Unexpected update selection.')
  const bytes = await download(
    repo + 'download/v' + r.version + '/' + asset.name,
    asset.size,
    signal,
    progress,
  )
  verifyAsset(bytes, asset)
  progress(-1)
  await io.mkdir(root, { recursive: true, mode: 0o700 })
  const directory = await io.mkdtemp(join(root, 'Folio-' + r.version + '-'))
  try {
    const archive = join(directory, 'download.zip'),
      bundle = join(directory, 'Folio.app')
    await io.writeFile(archive, bytes, { flag: 'wx', mode: 0o600 })
    const patch = asset.name.startsWith('Folio-Patch-')
    const dest = patch ? join(directory, 'patch') : directory
    await exec('/usr/bin/ditto', ['-x', '-k', archive, dest])
    await io.unlink(archive)
    if (patch) {
      await patchApp(dest, app, bundle, current, r.version)
      await io.rm(dest, { recursive: true })
    }
    await checkApp(bundle, r.version)
    const fingerprint = hash(Buffer.from(JSON.stringify(await index(bundle))))
    signal.throwIfAborted()
    return { directory, bundle, target: r.version, fingerprint }
  } catch (err) {
    await io.rm(directory, { recursive: true, force: true })
    throw err
  }
}
export async function recheck(stage: Staged) {
  await checkApp(stage.bundle, stage.target)
  if (stage.fingerprint !== hash(Buffer.from(JSON.stringify(await index(stage.bundle)))))
    throw Error('The staged app changed. Download the update again.')
}
// Run only after all editor windows approve quitting. Keep the previous app for recovery.
export function replaceApp(app: string, stage: Staged, relaunch: () => void) {
  if (
    basename(app) !== 'Folio.app' ||
    !raw.lstatSync(app).isDirectory() ||
    app.includes('/AppTranslocation/') ||
    app.startsWith('/Volumes/')
  )
    throw Error('Move Folio to Applications before installing updates.')
  const backup = join(stage.directory, 'Previous version')
  if (!raw.existsSync(backup)) raw.mkdirSync(backup, { mode: 0o700 })
  if (!raw.lstatSync(backup).isDirectory() || raw.existsSync(join(backup, 'Folio.app')))
    throw Error('Unexpected backup location.')
  const old = join(backup, 'Folio.app')
  raw.renameSync(app, old)
  try {
    raw.renameSync(stage.bundle, app)
    try {
      relaunch()
    } catch (err) {
      raw.renameSync(app, stage.bundle)
      throw err
    }
  } catch (err) {
    raw.renameSync(old, app)
    throw err
  }
  return old
}
