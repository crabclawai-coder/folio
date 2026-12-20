// Chrome starts this process for one reviewed clip. It has no HTTP listener and exposes no workspace reads.
import { homedir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { queueClip } from '../core/clips'
import manifest from './clipper/manifest.json'

process.umask(0o077)
const extensionId = createHash('sha256')
  .update(Buffer.from(manifest.key, 'base64'))
  .digest('hex')
  .slice(0, 32)
  .replace(/[0-9a-f]/g, (ch) => String.fromCharCode(97 + Number.parseInt(ch, 16)))
const origin = 'chrome-extension://' + extensionId + '/'
const limit = 2 * 1024 * 1024
const timer = setTimeout(() => process.exit(1), 12000)
function finish(result: { ok: boolean; opened?: boolean }) {
  clearTimeout(timer)
  process.stdin.pause()
  const reply = Buffer.from(JSON.stringify(result)),
    header = Buffer.alloc(4)
  header.writeUInt32LE(reply.length)
  process.stdout.write(Buffer.concat([header, reply]), () => process.exit(0))
}
if (process.argv[2] !== origin) process.exit(1)
let count = 0,
  payload: Buffer | undefined
const header = Buffer.alloc(4)
let received = 0,
  done = false
process.stdin.on('data', (data: Buffer) => {
  if (done) return
  try {
    if (!payload) {
      const n = Math.min(4 - count, data.length)
      data.copy(header, count, 0, n)
      count += n
      if (count !== 4) return
      const size = header.readUInt32LE()
      if (size < 2 || size > limit) throw Error()
      payload = Buffer.alloc(size)
      data = data.subarray(n)
    }
    if (received + data.length > payload.length) throw Error()
    received += data.copy(payload, received)
    if (received !== payload.length) return
    done = true
    const input = JSON.parse(payload.toString('utf8'))
    if (input.action !== 'review' || input.clip?.format !== 'markdown' || !input.clip?.url) throw Error()
    const root =
      process.env.FOLIO_HOME || join(homedir(), 'Library', 'Application Support', 'Folio', 'Workspace')
    const key = queueClip(root, input.clip)
    const opened =
      !process.env.FOLIO_HOME &&
      spawnSync(
        '/usr/bin/open',
        ['-a', join(homedir(), 'Applications', 'Folio.app'), 'folio://clip/' + key],
        { stdio: 'ignore', timeout: 5000 },
      ).status === 0
    finish({ ok: true, opened })
  } catch {
    done = true
    finish({ ok: false })
  }
})
process.stdin.on('end', () => {
  if (!done) finish({ ok: false })
})
