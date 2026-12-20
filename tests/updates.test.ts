import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign, createHash } from 'node:crypto'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readRelease, choose, verifyAsset, download, replaceApp, newer } from '../desktop/updates'
const bytes = Buffer.from('Synthetic package')
const full = {
  name: 'Folio-1.20.0-mac-arm64.zip',
  size: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'),
}
const patch = { ...full, name: 'Folio-Patch-1.9.0-to-1.20.0-mac-arm64.zip', size: 4 }
const release = { version: '1.20.0', assets: [full, patch], notes: 'Example' }
test('Verified updates prefer matching smaller patches and refuse downgrades', () => {
  assert.equal(choose(release, '1.9.0'), patch)
  assert.equal(choose(release, '1.9.0', true), full)
  assert.equal(choose(release, '1.18.1'), full)
  assert.equal(choose(release, '1.20.0'), undefined)
  assert.equal(choose(release, '2.0.0'), undefined)
  assert.throws(() => newer('1.2.3/path', '1.0.0'))
})
test('The updater requires a signed manifest and exact asset bytes', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const payload = JSON.stringify(release)
  const signature = sign(null, Buffer.from(payload), privateKey).toString('base64')
  const data = Buffer.from(JSON.stringify({ payload, signature }))
  const testKey = publicKey.export({ type: 'spki', format: 'pem' }).toString()
  assert.deepEqual(readRelease(data, testKey), release)
  assert.throws(() => readRelease(data))
  assert.throws(() => readRelease(Buffer.from(data.toString().replace('Example', 'Changed')), testKey))
  verifyAsset(bytes, full)
  assert.throws(() => verifyAsset(Buffer.alloc(bytes.length), full))
  assert.throws(() => verifyAsset(bytes.subarray(1), full))
})
test('Only approved HTTPS release hosts can be contacted', async () => {
  for (const url of [
    'https://github.com.example.org/',
    'http://github.com/',
    'https://user@github.com/',
    'file:///test',
  ])
    await assert.rejects(download(url, 100, new AbortController().signal), /Unexpected/)
})
test('A failed restart restores the app and leaves the update available', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'folio-test-update-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const app = join(dir, 'Folio.app'),
    directory = join(dir, 'stage'),
    bundle = join(directory, 'Folio.app')
  for (const [folder, text] of [
    [app, 'old'],
    [bundle, 'new'],
  ]) {
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'app'), text)
  }
  assert.throws(
    () =>
      replaceApp(app, { bundle, directory, target: '2.0.0', fingerprint: '' }, () => {
        throw Error('cancelled')
      }),
    /cancelled/,
  )
  assert.equal(readFileSync(join(app, 'app'), 'utf8'), 'old')
  assert.equal(readFileSync(join(bundle, 'app'), 'utf8'), 'new')
})
