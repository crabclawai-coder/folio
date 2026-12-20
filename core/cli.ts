import packageInfo from '../package.json'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { join, basename, dirname, resolve } from 'node:path'
import { homedir } from 'node:os'
import { execFileSync } from 'node:child_process'
import {
  readFileSync,
  createReadStream,
  existsSync,
  openSync,
  closeSync,
  fstatSync,
  writeFileSync,
  fsyncSync,
  linkSync,
  unlinkSync,
} from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { cleanId, pageUrl, isPageLink } from './types'
import { launchPage } from './launch'

process.umask(0o077)
const usage = `Folio on this Mac
  folio                              Open Folio
  folio open [--tab|--window] <ID or link>  Open a local page
  folio status                       Check the installed local connection
  folio search <words>               Search local titles, notes and properties
  folio fetch <page ID or link>       Read a page and its revision
  folio attach <page> <file path>     Attach a local file, up to 256 MiB
  folio save <file ID> <new path>     Save a verified copy without overwriting
  folio tools [name]                 List local tools or print one input schema
  folio call <name>                  Read one JSON object from stdin, call that tool`
async function main() {
  const [command = 'open', ...args] = process.argv.slice(2)
  if (command === 'open') {
    const app = join(homedir(), 'Applications', 'Folio.app')
    if (args.length === 0) {
      execFileSync('/usr/bin/open', [app])
      return
    }
    const destination = args[0] === '--tab' ? 'tab' : args[0] === '--window' ? 'window' : 'current'
    if (destination !== 'current') args.shift()
    if (args.length !== 1) throw Error('Choose one Folio page')
    const id = cleanId(args[0])
    if (!/^[A-Za-z0-9_-]{1,120}$/.test(id)) throw Error('Use a Folio page ID or a folio://page/ link.')
    const view = args[0].match(/[?&]v=([a-f0-9-]{32,36})\b/i)?.[1]
    launchPage(isPageLink(args[0]) ? args[0] : pageUrl(id) + (view ? '?v=' + view : ''), destination)
    return
  }
  if (['help', '--help', '-h'].includes(command)) {
    console.log(usage)
    return
  }
  if (!['status', 'search', 'fetch', 'tools', 'call', 'attach', 'save'].includes(command)) throw Error(usage)
  const client = new Client({ name: 'Folio local command', version: packageInfo.version })
  const env: Record<string, string> = {}
  if (process.env.FOLIO_HOME) env.FOLIO_HOME = process.env.FOLIO_HOME
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [join(__dirname, 'folio-mcp.cjs')],
    env,
  })
  try {
    await client.connect(transport)
    async function call(name: string, input: Record<string, unknown> = {}) {
      const result = await client.callTool({ name, arguments: input }, undefined, { timeout: 930000 })
      const parts = (result.content as any[])
        .filter((part) => part.type === 'text')
        .map((part) => part.text)
        .join('\n')
      if (result.isError) throw Error(parts)
      return JSON.parse(parts)
    }
    if (command === 'attach' || command === 'save') {
      if (args.length !== 2 || !args[1].trim()) throw Error(usage)
      const [id, path] = args
      if (command === 'attach') {
        const fd = openSync(path, 'r')
        try {
          const stat = fstatSync(fd)
          if (!stat.isFile() || stat.size > 256 * 1024 * 1024)
            throw Error('Choose a regular file of up to 256 MiB')
          const page = await call('fetch', { id, length: 1 })
          const details = { id: page.id, expected_revision: page.rev }
          if (page.locked) throw Error('Unlock the page before attaching files')
          if (!stat.size) {
            console.log(
              JSON.stringify(
                await call('create_attachment', { ...details, name: basename(path), base64: '' }),
              ),
            )
            return
          }
          const read = (max: number) =>
            createReadStream(path, { fd, autoClose: false, start: 0, highWaterMark: max })
          const digest = createHash('sha256')
          for await (const bytes of read(1048576)) digest.update(bytes)
          const sha256 = digest.digest('hex')
          const { upload_id, max_part_bytes } = await call('create_file_upload', {
            name: basename(path),
            bytes: stat.size,
            sha256,
          })
          let offset = 0
          for await (const bytes of read(max_part_bytes)) {
            const next = await call('upload_file_part', {
              upload_id,
              offset,
              base64: bytes.toString('base64'),
            })
            if (next.next_offset !== offset + bytes.length) throw Error('Unexpected upload offset')
            offset = next.next_offset
          }
          if (offset !== stat.size) throw Error('The file changed during upload')
          const result = await call('complete_file_upload', { upload_id, ...details })
          if (result.file.hash !== sha256) throw Error('The attachment did not match the source')
          console.log(JSON.stringify(result))
        } finally {
          closeSync(fd)
        }
      } else {
        const output = resolve(path)
        if (existsSync(output)) throw Error('Choose a new destination. The existing file is unchanged.')
        const temporary = join(dirname(output), '.folio-' + randomUUID() + '.partial')
        const fd = openSync(temporary, 'wx', 0o600)
        const digest = createHash('sha256')
        try {
          let offset = 0
          while (true) {
            const part = await call('get_file_content', { file_id: id, offset, length: 100000 })
            if (part.offset !== offset) throw Error('Unexpected download offset')
            const bytes = Buffer.from(part.content, 'base64')
            digest.update(bytes)
            writeFileSync(fd, bytes)
            offset += bytes.length
            if (part.next_offset === null) {
              if (offset !== part.file.size || digest.digest('hex') !== part.file.hash)
                throw Error('The saved file did not match the original')
              fsyncSync(fd)
              // A hard link publishes the finished copy atomically and refuses an existing target.
              linkSync(temporary, output)
              console.log(JSON.stringify({ path: output, bytes: offset, sha256: part.file.hash }))
              break
            }
            if (!bytes.length || part.next_offset !== offset) throw Error('Unexpected download length')
          }
        } finally {
          closeSync(fd)
          unlinkSync(temporary)
        }
      }
      return
    }
    if (command === 'tools') {
      const { tools } = await client.listTools()
      if (args.length) {
        const tool = tools.find((t) => t.name === args[0])
        if (!tool) throw Error('No such Folio tool')
        console.log(JSON.stringify(tool, null, 2))
      } else console.log(tools.map((t) => t.name + '  ' + t.description).join('\n'))
      return
    }
    if (command !== 'status' && !args.length) throw Error(usage)
    const name = command === 'status' ? 'get_self' : command === 'call' ? args[0] : command
    let input: Record<string, unknown> = {}
    if (command === 'search') input = { query: args.join(' ') }
    if (command === 'fetch') input = { id: args[0] }
    if (command === 'call') {
      if (process.stdin.isTTY) throw Error('Pipe a JSON object to folio call ' + name)
      try {
        input = JSON.parse(readFileSync(0, 'utf8') || '{}')
      } catch {
        throw Error('Expected JSON on stdin')
      }
      if (!input || Array.isArray(input) || typeof input !== 'object') throw Error('Pass one JSON object')
    }
    console.log(JSON.stringify(await call(name, input)))
  } finally {
    await client.close()
  }
}
main().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
