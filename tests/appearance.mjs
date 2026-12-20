import { _electron as electron } from 'playwright'
import { mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'folio-appearance-'))
const app = await electron.launch({
  ...(process.argv[2] ? { executablePath: resolve(process.argv[2]), args: [] } : { args: ['.'] }),
  env: { ...process.env, FOLIO_HOME: root },
})
const page = await app.firstWindow()
const ui = (op, args) => page.evaluate(([o, a]) => window.folio.run(o, a), [op, args])
const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
const errors = []

const tab = (name) => page.getByRole('tab', { name, exact: true }).click()
const find = (term) => page.getByLabel('Find artwork').fill(term)
try {
  page.setDefaultTimeout(6500)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.locator('.home-view').waitFor()
  const p = await ui('create', {
    title: 'Travel notebook',
    markdown: 'The route takes us through the valley.',
  })
  const get = () => ui('get', { id: p.id })
  await page.reload()
  await page.locator('aside .tree').filter({ hasText: 'Travel notebook' }).first().click()
  await click('Add icon')
  await find('compass')
  await click('compass')
  await page.locator('.big-icon').waitFor()
  assert.equal((await get()).icon, '🧭')
  await page.locator('.big-icon').click()
  await tab('Icons')
  await click('Colour purple')
  await find('mountain')
  await click('mountain snow')
  await page.waitForFunction(() => document.querySelector('.big-icon .symbol-icon')?.naturalWidth > 0)
  assert.equal((await get()).icon, 'symbol:mountain-snow:purple')
  await click('Add cover')
  await click('summit')
  const frame = page.locator('.page-cover')
  await frame.hover()
  await click('Reposition')
  await frame.press('Shift+ArrowDown')
  await click('Save position')
  await page.getByText('Save position', { exact: true }).waitFor({ state: 'hidden' })
  assert.deepEqual((await get()).coverFocus, { x: 50, y: 52 })
  await frame.hover()
  await click('Reposition')
  const rect = await frame.boundingBox()
  await page.mouse.move(rect.x + 100, rect.y + 30)
  await page.mouse.down()
  await page.mouse.move(rect.x + 100, rect.y + 114, { steps: 8 })
  await page.mouse.up()
  assert.notEqual(await frame.evaluate((el) => el.style.backgroundPosition), '50% 52%')
  await click('Cancel')
  assert.equal(await frame.evaluate((el) => el.style.backgroundPosition), '50% 52%')
  if (process.env.FOLIO_PREVIEW) await page.screenshot({ path: 'build/appearance.png' })
  await frame.hover()
  await click('Change cover')
  await page
    .locator('.art-modal input[type=file]')
    .setInputFiles(resolve('build/Folio.iconset/icon_128x128.png'))
  await page.locator('.art-modal').waitFor({ state: 'detached' })
  const cover = await get()
  assert.ok(cover.cover.startsWith('folio-asset:'))
  assert.equal(cover.coverFocus, undefined)
  await page.locator('.big-icon').click()
  await tab('Workspace images')
  await click('icon_128x128.png')
  await page.locator('.art-modal').waitFor({ state: 'detached' })
  assert.equal((await get()).icon, cover.cover)
  assert.equal((await ui('attachments')).length, 1)
  await page.locator('.big-icon').click()
  await tab('Icons')
  if (process.env.FOLIO_PREVIEW) await page.screenshot({ path: 'build/appearance-icon.png' })
  await click('Remove')
  await page.locator('.big-icon').waitFor({ state: 'detached' })
  assert.deepEqual(errors, [])
  console.log('Offline emoji, searchable icons, keyboard and drag positioning, local upload and reuse passed')
} catch (e) {
  await page.screenshot({ path: 'build/art-error.png' })
  console.log(errors)
  throw e
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}
