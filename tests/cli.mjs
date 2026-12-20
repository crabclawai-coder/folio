import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, statSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { randomBytes } from 'node:crypto'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'folio-command-'))
const cli = resolve(process.argv[2] || 'dist/folio-cli.cjs')
const call = (args, input = {}) =>
  JSON.parse(
    execFileSync(process.execPath, [cli, ...args], {
      env: { ...process.env, FOLIO_HOME: root },
      encoding: 'utf8',
      stdio: 'pipe',
      input: JSON.stringify(input),
    }),
  )
try {
  const [note] = call(['call', 'create_pages'], { pages: [{ title: 'Multi part test' }] })
  assert.equal(call(['search', 'Multi']).results[0].id, note.id)
  for (const size of [7200031, 0, 137]) {
    const file = join(root, 'document 🎵 ' + size + '.dat')
    const sample = randomBytes(size)
    writeFileSync(file, sample)
    const saved = call(['attach', note.url, file])
    assert.equal(saved.file.size, size)
    const result = call(['save', saved.url, file + '.copy'])
    assert.equal(result.sha256, saved.file.hash)
    assert.equal(statSync(result.path).mode & 0o777, 0o600)
    assert.ok(sample.equals(readFileSync(result.path)))
    assert.throws(() => call(['save', saved.file.id, file]), /existing file/)
    assert.ok(sample.equals(readFileSync(file)))
  }
  assert.equal(call(['call', 'list_attachments'], { page_id: note.id }).total, 3)
  console.log(
    'Folio command round trip passed for 3 files, including empty and multi-part. Existing destinations protected.',
  )
} finally {
  rmSync(root, { recursive: true, force: true })
}
