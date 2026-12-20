import { _electron as electron } from 'playwright'
import { mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'folio-row-templates-'))
const app = await electron.launch({
  ...(process.argv[2] ? { executablePath: resolve(process.argv[2]), args: [] } : { args: ['.'] }),
  env: { ...process.env, FOLIO_HOME: root },
})
const page = await app.firstWindow()
const ui = (op, args) => page.evaluate(([op, args]) => window.folio.run(op, args), [op, args])
const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
const view = (name) => page.locator('.view-tabs button[title="' + name + '"]').click()
const errors = []
const title = page.locator('.page-title')
const waitTitle = (s) => page.waitForFunction((s) => document.querySelector('.page-title')?.value === s, s)
const open = (id) =>
  app.evaluate(
    ({ BrowserWindow }, id) => BrowserWindow.getAllWindows()[0].webContents.send('folio:event', 'open', id),
    id,
  )
const menu = async (name) => {
  await click('Row templates')
  await click('Options for ' + name)
}
try {
  page.setDefaultTimeout(7000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.locator('.home-view').waitFor()
  const db = await ui('create', {
    kind: 'database',
    title: 'Project visits',
    db: {
      title: 'Title',
      fields: [
        { name: 'Priority', type: 'select', options: ['High', 'Low'] },
        { name: 'Notes', type: 'text' },
      ],
      views: [
        { id: 'tbl', type: 'table', name: 'Table' },
        { id: 'brd', type: 'board', name: 'Board', group: 'Priority' },
      ],
    },
  })
  const old = await ui('create', { parent: db.id, title: 'Existing visit', props: { Priority: 'Low' } })
  await page.reload()
  await page.locator('.home-view').waitFor()
  await open(db.id)
  await click('Row templates')
  await click('New template')
  await page.locator('.template-hint').waitFor()
  await title.fill('Visit {{today}}')
  await title.press('Enter')
  await page.locator('.bn-editor').first().click()
  await page.keyboard.type('Ask {{me}} for the keys')
  await click('Back to database')
  await menu('Visit {{today}}')
  await click('Set as database default')
  await page.locator('button[title="New from Visit {{today}}"]').waitFor()
  const settings = await ui('get', { id: db.id })
  assert.ok(settings.db.defaultTemplate)
  await click('Row templates')
  await page.locator('.template-badge').waitFor()
  await page.screenshot({ path: 'build/row-templates.png' })
  await page.keyboard.press('Escape')
  await page.locator('.new-row-menu button').first().click()
  await page.waitForFunction(() => /^Visit \d{4}-/.test(document.querySelector('.page-title')?.value))
  const body = await page.locator('.bn-editor').first().innerText()
  assert.match(body, /the keys/)
  assert.ok(!body.includes('{{me}}'))
  await open(db.id)
  await view('Board')
  await menu('Empty page')
  await click('Set as default for this view')
  await page.locator('.new-row-menu button[title="New page"]').waitFor()
  await view('Table')
  await page.locator('button[title="New from Visit {{today}}"]').waitFor()
  await open(old.id)
  await waitTitle(old.title)
  await click('Use a row template')
  await click('Visit {{today}}')
  await page.locator('.bn-editor').filter({ hasText: 'for the keys' }).first().waitFor()
  const filled = await ui('get', { id: old.id })
  assert.equal(filled.props.Priority, 'Low')
  assert.equal(filled.title, old.title)
  assert.equal(filled.rev, old.rev + 1)
  await open(db.id)
  await menu('Visit {{today}}')
  await click('Duplicate template')
  await waitTitle('Visit {{today}} (copy)')
  await page.locator('.template-hint').waitFor()
  await click('Back to database')
  await menu('Visit {{today}} (copy)')
  await click('Edit template')
  await waitTitle('Visit {{today}} (copy)')
  assert.deepEqual(errors, [])
  console.log(
    'Templates, date and author, independent view defaults, existing records and duplication passed',
  )
} catch (e) {
  await page.screenshot({ path: 'build/row-templates-failure.png' }).catch(() => {})
  throw e
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}
