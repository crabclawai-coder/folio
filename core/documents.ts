import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, constants, fstatSync, openSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { type Workspace } from './store'
import { documentType, readableFile, type FileText, type ReadResult } from './documentKinds'

// The app, installed bridge and local build each resolve their own trusted executable.
// Never execute anything from a document, workspace, PATH or caller-supplied directory.
function helper() {
  if (typeof __dirname === 'string') {
    if (basename(__dirname) === 'Bridge') return join(__dirname, 'folio-read')
    if (process.resourcesPath && __dirname.includes('/app.asar/'))
      return join(process.resourcesPath, 'folio-read')
    return join(__dirname, '..', 'build', 'folio-read')
  }
  return join(import.meta.dirname, '..', 'build', 'folio-read')
}
let processing = 0
function recognise(bytes: Buffer, kind: 'image' | 'pdf', signal?: AbortSignal) {
  if (processing >= 2) throw Error('Two files are being read already. Please try again in a moment.')
  if (signal?.aborted) throw Error('Stopped')
  processing++
  return new Promise<ReadResult>((resolve, reject) => {
    const child = spawn(helper(), [kind], {
      signal,
      stdio: ['pipe', 'pipe', 'ignore'],
      env: { HOME: homedir(), PATH: '/usr/bin:/bin', LANG: 'en_GB.UTF-8', TMPDIR: process.env.TMPDIR },
    })
    const output: Buffer[] = []
    let length = 0
    const timer = setTimeout(() => child.kill('SIGKILL'), 60000)
    child.once('error', () => {
      clearTimeout(timer)
      reject(Error(signal?.aborted ? 'Stopped' : 'Could not start the Folio document reader.'))
    })
    child.stdout.on('data', (data: Buffer) => {
      length += data.length
      if (length > 6_100_000) child.kill('SIGKILL')
      else output.push(data)
    })
    child.once('close', (code) => {
      clearTimeout(timer)
      if (signal?.aborted) return reject(Error('Stopped'))
      if (code === 4) return reject(Error('This PDF is locked or copying is disabled.'))
      if (code === null) return reject(Error('The local document reader stopped before it finished.'))
      try {
        if (code !== 0) throw Error()
        const data = JSON.parse(Buffer.concat(output).toString('utf8'))
        if (typeof data.text !== 'string' || data.text.length > 1000003) throw Error()
        resolve(data)
      } catch {
        reject(Error('This file could not be read on this Mac.'))
      }
    })
    child.stdin.on('error', () => {})
    child.stdin.end(bytes)
  }).finally(() => {
    processing--
  })
}
function plain(bytes: Buffer): ReadResult {
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    if (text.includes('\0')) throw Error()
  } catch {
    throw Error('Please use UTF-8 text.')
  }
  return {
    text: text.slice(0, 1000000),
    pages: 1,
    visited: 1,
    recognised: 0,
    empty: 0,
    truncated: text.length > 1000000,
  }
}
export async function readDocument(
  db: Workspace,
  reference: string,
  signal?: AbortSignal,
): Promise<FileText> {
  const id = reference.replace(/^folio-asset:\/\/files\//, '').split('/')[0]
  const attached = db.attachments().find((f) => f.id === id)
  if (!attached) throw Error('Choose an attachment from a current Folio page.')
  const { path, file } = db.file(id)
  const kind = documentType(file.name)
  if (!kind || !readableFile(file))
    throw Error('Choose a PDF or image up to 50 MB or a UTF-8 text file up to 8 MB.')
  let bytes: Buffer
  try {
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW)
    try {
      const stats = fstatSync(fd)
      if (!stats.isFile() || stats.size !== file.size) throw Error()
      bytes = readFileSync(fd)
      if (createHash('sha256').update(bytes).digest('hex') !== file.hash) throw Error()
    } finally {
      closeSync(fd)
    }
  } catch {
    throw Error('File verification failed. Check this file in your backup.')
  }
  const data = kind === 'text' ? plain(bytes) : await recognise(bytes, kind, signal)
  if (!data.text.trim()) throw Error('No readable text was found in this file.')
  const notes = [
    data.recognised ? 'Includes text recognition. Check the original.' : '',
    data.empty ? data.empty + ' page(s) had no readable text.' : '',
    data.truncated ? 'Part of this file was omitted.' : '',
  ]
    .filter(Boolean)
    .join(' ')
  return {
    ...data,
    title: file.name,
    file_id: id,
    parent: attached.pages[0],
    url: attached.url,
    notice: notes || undefined,
  }
}
