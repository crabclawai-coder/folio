// Generate a known fixture silently. Never read the microphone, speakers or a personal recording.
import { _electron as electron } from 'playwright'
import { mkdtempSync, rmSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'folio-speech-'))
const sound = join(root, 'Sample meeting.aiff')
execFileSync('/usr/bin/say', [
  '-o',
  sound,
  'The project meeting is on Tuesday. Remember to book the train to London. Please review the plan on Monday.',
])
const wave = join(root, 'Sample meeting.wav')
execFileSync('/opt/homebrew/bin/ffmpeg', [
  '-loglevel',
  'error',
  '-i',
  sound,
  '-ar',
  '16000',
  '-ac',
  '1',
  wave,
])
const app = await electron.launch({
  ...(process.argv[2] ? { executablePath: resolve(process.argv[2]), args: [] } : { args: ['.'] }),
  env: { ...process.env, FOLIO_HOME: root },
})
const call = (tool, params) =>
  JSON.parse(
    execFileSync(process.execPath, [resolve(process.argv[3] || 'dist/folio-cli.cjs'), 'call', tool], {
      input: JSON.stringify(params),
      encoding: 'utf8',
      env: { ...process.env, FOLIO_HOME: root },
    }),
  )
try {
  const page = await app.firstWindow()
  page.setDefaultTimeout(12000)
  const button = (name) => page.getByRole('button', { name, exact: true }).first()
  await button('Meetings').click()
  await page.getByLabel('Recording file').setInputFiles(wave)
  await button('Transcribe locally').click()
  await page.waitForFunction(() => document.querySelector('.transcript textarea,.transcript .danger'), null, {
    timeout: 120000,
  })
  if (await page.locator('.transcript .danger').count())
    throw Error(await page.locator('.transcript .danger').innerText())
  const heard = await page.getByLabel('Transcript', { exact: true }).inputValue()
  console.log('Local test audio', heard.slice(0, 200))
  assert.match(heard, /Tuesday/i)
  assert.match(heard, /London/i)
  await button('Add to meeting note').click()
  await page.waitForFunction(() =>
    document.querySelector('article .bn-editor')?.textContent?.includes('London'),
  )
  const pages = call('list_pages', { source: 'meetings' })
  assert.equal(pages.total, 1)
  assert.match(call('fetch', { id: pages.results[0].id }).markdown, /Tuesday/i)
  const f = call('list_attachments', { page_id: pages.results[0].id }).results[0]
  assert.ok(f)
  const data = call('transcribe_attachment', { file_id: f.id, language: 'auto' })
  assert.match(data.transcript, /London/i)
  assert.ok(!readdirSync(root).some((n) => n.startsWith('.speech-')))
  console.log(
    'Recording import, review, insertion, MCP read-back and speech recognition passed. Temporary audio cleaned.',
  )
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}
