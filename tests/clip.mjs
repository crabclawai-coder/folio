import { chromium, _electron as electron } from 'playwright'
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
  cpSync,
  readdirSync,
  rmSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'folio-clipper-'))
const profile = join(root, 'Test Browser')
const folder = join(profile, 'NativeMessagingHosts')
const ext = join(root, 'Web Clipper')
const host = join(root, 'host')
const source = process.argv[3] ? resolve(process.argv[3], '../clip-host.cjs') : resolve('dist/clip-host.cjs')
const quote = (s) => "'" + s.replaceAll("'", "'\\''") + "'"
let chrome, app
try {
  mkdirSync(folder, { recursive: true })
  cpSync('desktop/clipper', ext, { recursive: true })
  for (const width of [16, 32, 128])
    copyFileSync('build/Folio.iconset/icon_' + width + 'x' + width + '.png', join(ext, width + '.png'))
  const manifest = JSON.parse(readFileSync(join(ext, 'manifest.json'), 'utf8'))
  assert.deepEqual(manifest.permissions.sort(), ['activeTab', 'nativeMessaging', 'scripting'])
  assert.equal(manifest.host_permissions, undefined)
  const id = createHash('sha256')
    .update(Buffer.from(manifest.key, 'base64'))
    .digest('hex')
    .slice(0, 32)
    .replace(/[0-9a-f]/g, (ch) => String.fromCharCode(97 + Number.parseInt(ch, 16)))
  const origin = 'chrome-extension://' + id + '/'
  writeFileSync(
    host,
    '#!/bin/sh\nexport FOLIO_HOME=' +
      quote(root) +
      '\nexec ' +
      quote(process.execPath) +
      ' ' +
      quote(source) +
      ' "$@"\n',
    { mode: 0o700 },
  )
  writeFileSync(
    join(folder, 'uk.folio.clipper.json'),
    JSON.stringify({
      name: 'uk.folio.clipper',
      description: 'Local test',
      type: 'stdio',
      path: host,
      allowed_origins: [origin],
    }),
  )
  assert.equal(spawnSync(host, ['chrome-extension://wrong/'], { input: '{}' }).status, 1)
  chrome = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    headless: true,
    args: [
      '--disable-extensions-except=' + ext,
      '--load-extension=' + ext,
      '--enable-unsafe-extension-debugging',
      '--disable-background-networking',
    ],
  })
  const tab = chrome.pages()[0]
  const site = 'http://127.0.0.1:43859/press/2028'
  await tab.route('**/*', (r) =>
    r.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<!doctype html><title>Observatory news</title><nav>Ignored banner</nav><article><h1>New telescope</h1><p id="part">Doors open on Friday.</p><p>Read the <a href="/guide?utm_campaign=example">guide</a> for details.</p><form><textarea>Private draft</textarea></form><div hidden>Hidden copy</div><script type="text/plain">Ignored script</script></article>',
    }),
  )
  await tab.goto(site + '?utm_source=example#news')
  const session = await chrome.newCDPSession(tab)
  const { targetInfo: pageTarget } = await session.send('Target.getTargetInfo')
  const browserSession = await chrome.browser().newBrowserCDPSession()
  const { targetInfos: tabs } = await browserSession.send('Target.getTargets', { filter: [{ type: 'tab' }] })
  const targetId =
    pageTarget.parentId ??
    tabs.find((t) => t.url.startsWith(site))?.targetId ??
    (tabs.length === 1 ? tabs[0].targetId : null)
  assert.ok(targetId, 'Expected a single test browser tab')
  // Only the action popup for this test extension in this disposable browser is attached.
  const openPopup = async (expected) => {
    await tab.bringToFront()
    await browserSession.send('Extensions.triggerAction', { targetId, id })
    let action
    for (let i = 0; i < 80; i++) {
      action = (await browserSession.send('Target.getTargets')).targetInfos.find(
        (p) => p.type === 'page' && p.url === origin + 'popup.html',
      )
      if (action) break
      await tab.waitForTimeout(50)
    }
    assert.ok(action, 'The Folio popup was not presented')
    const { sessionId } = await browserSession.send('Target.attachToTarget', {
      targetId: action.targetId,
      flatten: false,
    })
    let next = 0
    function send(method, params = {}) {
      return new Promise((resolve, reject) => {
        const n = ++next
        const stop = () => {
          browserSession.off('Target.receivedMessageFromTarget', received)
          clearTimeout(timer)
        }
        const timer = setTimeout(() => {
          stop()
          reject(Error('Popup request timeout'))
        }, 4500)
        function received(event) {
          if (event.sessionId !== sessionId) return
          const message = JSON.parse(event.message)
          if (message.id !== n) return
          stop()
          if (message.error) reject(Error(message.error.message))
          else resolve(message.result)
        }
        browserSession.on('Target.receivedMessageFromTarget', received)
        browserSession
          .send('Target.sendMessageToTarget', {
            sessionId,
            message: JSON.stringify({ id: n, method, params }),
          })
          .catch((e) => {
            stop()
            reject(e)
          })
      })
    }
    const inspect = async (expression) =>
      (await send('Runtime.evaluate', { expression, returnByValue: true })).result.value
    const until = async (expression) => {
      for (let n = 0; n < 90; n++) {
        if (await inspect(expression)) return
        await tab.waitForTimeout(70)
      }
      throw Error(
        'The local popup did not finish. ' +
          (await inspect("document.querySelector('#status')?.textContent")),
      )
    }
    await until("document.querySelector('#save')?.disabled===false")
    assert.equal(await inspect("document.querySelector('#kind').value"), expected)
    if (process.env.FOLIO_PREVIEW) {
      const image = await send('Page.captureScreenshot', { format: 'png' }).catch(() => null)
      if (image) writeFileSync('build/clipper-' + expected + '.png', Buffer.from(image.data, 'base64'))
    }
    await inspect("document.querySelector('#save').click()")
    await until("document.querySelector('#save')?.textContent==='Sent to this Mac'")
    await browserSession.send('Target.detachFromTarget', { sessionId })
    await browserSession.send('Target.closeTarget', { targetId: action.targetId }).catch(() => {})
  }
  await openPopup('article')
  const inbox = join(root, 'Pending clips')
  const pending = readdirSync(inbox)
  assert.equal(pending.length, 1)
  const actual = JSON.parse(readFileSync(join(inbox, pending[0]), 'utf8'))
  assert.equal(actual.url, site + '#news')
  assert.match(actual.content, /Doors open on Friday/)
  assert.match(actual.content, /\[guide\]\(http:\/\/127.0.0.1:43859\/guide\)/)
  assert.doesNotMatch(actual.content, /Ignored|Private|Hidden|utm_campaign/)
  console.log('Chrome extension button, article, source, links, exclusions and Native Messaging passed')
  await tab.evaluate(() => {
    const r = document.createRange()
    r.selectNodeContents(document.getElementById('part'))
    const s = getSelection()
    s.removeAllRanges()
    s.addRange(r)
  })
  await openPopup('selection')
  assert.equal(readdirSync(inbox).length, 2)
  const passage = readdirSync(inbox).find((f) => f !== pending[0])
  assert.equal(JSON.parse(readFileSync(join(inbox, passage), 'utf8')).content, 'Doors open on Friday.')
  await chrome.close()
  chrome = null
  console.log('Selection-only clipping verified in a separate Chromium profile')
  app = await electron.launch({
    ...(process.argv[2] ? { executablePath: resolve(process.argv[2]), args: [] } : { args: ['.'] }),
    env: { ...process.env, FOLIO_HOME: root },
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(9000)
  const ui = (op, args) => page.evaluate(([o, a]) => window.folio.run(o, a), [op, args])
  const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
  await page.locator('.home-view').waitFor()
  const library = await ui('create', {
    kind: 'database',
    title: 'Reading list',
    db: { title: 'Title', fields: [], views: [{ id: 't', name: 'All', type: 'table' }] },
  })
  await page.reload()
  await page.locator('.home-view').waitFor()
  const ticket = pending[0].split('.')[0]
  await app.evaluate(
    ({ app }, url) => app.emit('open-url', { preventDefault() {} }, url),
    'folio://clip/' + ticket,
  )
  const editor = page.getByRole('dialog', { name: 'Review web clip' })
  await editor.getByLabel('Save in').selectOption(library.id)
  await editor.getByLabel('Store the link').selectOption('new')
  await editor.getByLabel('Your note').fill('Bring a notebook')
  await click('Save clip')
  await page.getByText('Doors open on Friday.', { exact: true }).first().waitFor()
  const result = (await ui('index')).pages.find((p) => p.parent === library.id)
  assert.equal(result.props.URL, site + '#news')
  assert.equal(result.title, 'Observatory news')
  assert.equal(readdirSync(inbox).length, 1)
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].webContents.send('folio:event', 'pendingClips'),
  )
  await page.getByRole('dialog', { name: 'Pending web clips' }).getByText('Observatory news').click()
  await click('Later')
  assert.equal(readdirSync(inbox).length, 1)
  // A synthetic pasteboard leaves the Mac user's clipboard alone.
  await app.evaluate(({ clipboard, BrowserWindow }) => {
    clipboard.readText = async () => 'North star\n\nNo source link needed.'
    BrowserWindow.getAllWindows()[0].webContents.send('folio:event', 'clipboardClip')
  })
  const copy = page.getByRole('dialog', { name: 'Clip from clipboard' })
  await copy.getByLabel('Save in').selectOption('')
  await click('Save clip')
  await page.getByText('No source link needed.', { exact: true }).first().waitFor()
  console.log('App review, URL property, deferred clip and explicit clipboard action passed')
} catch (e) {
  if (chrome)
    for (const tab of chrome.pages())
      if (tab.url().startsWith('chrome-extension://'))
        console.log(
          'Popup',
          await tab
            .locator('body')
            .innerText({ timeout: 1000 })
            .catch(() => 'unavailable'),
        )
  if (app) await (await app.firstWindow()).screenshot({ path: 'build/clipper-error.png' })
  throw e
} finally {
  await app?.close()
  await chrome?.close()
  rmSync(root, { recursive: true, force: true })
}
