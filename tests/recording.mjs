// Generate a known fixture silently. Never read the microphone, speakers or a personal recording.
import { _electron as electron } from 'playwright'
import { mkdtempSync, rmSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'folio-recorder-'))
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
  // Stub the operating system prompt and supply only an in-memory synthesised stream.
  await app.evaluate(({ systemPreferences, BrowserWindow }) => {
    systemPreferences.askForMediaAccess = async (type) => type === 'microphone'
    BrowserWindow.getAllWindows()[0].focus()
  })
  await page.evaluate((bytes) => {
    navigator.mediaDevices.getUserMedia = async (opts) => {
      if (opts.video || !opts.audio) throw Error('Unexpected capture request')
      const c = new AudioContext()
      await c.resume()
      const dest = c.createMediaStreamDestination()
      const src = c.createBufferSource()
      src.buffer = await c.decodeAudioData(Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0)).buffer)
      src.connect(dest)
      src.onended = () => (window.finishedFixture = true)
      src.start(c.currentTime + 0.5)
      window.stream = dest.stream
      return dest.stream
    }
  }, readFileSync(wave).toString('base64'))
  await button('Record meeting').click()
  assert.ok(await button('Start recording').isDisabled())
  await page.getByLabel('Everyone has agreed').check()
  await button('Start recording').click()
  await button('Pause').click()
  await button('Resume').click()
  await page.waitForFunction(() => window.finishedFixture)
  await button('Stop recording').click()
  await page.getByLabel('Review audio').waitFor()
  assert.ok(await page.evaluate(() => window.stream.getAudioTracks()[0].readyState === 'ended'))
  await page.keyboard.press('Escape')
  await button('Keep recording').click()
  await button('Save recording').click()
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
  await page.getByText('Label speakers').click()
  await page.locator('input[aria-label^="Speaker at"]').first().fill('Facilitator')
  assert.match(await page.getByLabel('Transcript', { exact: true }).inputValue(), /Facilitator/)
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
  const dual = join(root, 'Sample.channels.weba')
  execFileSync('/opt/homebrew/bin/ffmpeg', [
    '-loglevel',
    'error',
    '-i',
    wave,
    '-af',
    'pan=stereo|c0=0*c0|c1=c0',
    '-c:a',
    'libopus',
    '-f',
    'webm',
    dual,
  ])
  await button('Meetings').click()
  await page.getByLabel('Recording file').setInputFiles(dual)
  await button('Transcribe locally').click()
  await page.getByLabel('Transcript', { exact: true }).waitFor({ timeout: 90000 })
  assert.match(await page.getByLabel('Transcript', { exact: true }).inputValue(), /\[Mac audio\].*Tuesday/i)
  console.log('Dual-channel Mac audio attribution passed')
  assert.ok(!readdirSync(root).some((n) => n.startsWith('.speech-')))
  console.log(
    'Recording, pause, resume, save, review, insertion, MCP read-back and speech recognition passed. Temporary audio cleaned.',
  )
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}
