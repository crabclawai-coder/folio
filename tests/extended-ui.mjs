// Desktop import/export, local links, task views and recovery. Uses only synthetic records.
import { _electron as electron } from 'playwright'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, rmSync, readdirSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'folio-check-'))
const app = await electron.launch({
  ...(process.argv[2] ? { executablePath: resolve(process.argv[2]), args: [] } : { args: ['.'] }),
  env: { ...process.env, FOLIO_HOME: root },
})
const errors = []
mkdirSync('test-results', { recursive: true })
const page = await app.firstWindow()
try {
  page.setDefaultTimeout(10000)
  page.on('pageerror', (error) => errors.push(error.message))
  const call = (op, data) => page.evaluate(([name, args]) => window.folio.run(name, args), [op, data])
  const event = (name, arg) =>
    app.evaluate(
      ({ BrowserWindow }, data) => BrowserWindow.getAllWindows()[0].webContents.send('folio:event', ...data),
      [name, arg],
    )
  const click = (title) => page.getByRole('button', { name: title, exact: true }).first().click()
  const saved = () =>
    page.waitForFunction(() => document.querySelector('.saved')?.textContent.includes('Saved'))
  const show = async (id) => {
    await app.evaluate(({ app }, id) => {
      app.emit('open-url', { preventDefault() {} }, 'folio://page/' + id)
    }, id)
    await page.waitForFunction((k) => document.querySelector('article')?.dataset.id === k, id)
  }
  await page.locator('.home-view').waitFor()
  const sourceId = 'a'.repeat(32)
  const older = 'https://app.notion.com/p/' + sourceId
  const p = await call('create', {
    id: sourceId,
    source: older,
    title: 'Weekend walking',
    icon: '🥾',
    cover: 'forest',
    markdown:
      '## Packing list\n\nBring a **warm coat** and a spare map.\n\n- [ ] Pack water\n- [x] Download offline maps',
  })
  const target = await call('create', {
    title: 'Trail map',
    markdown: 'See [the list](folio://page/' + p.id + ')',
  })
  const db = await call('create', { title: 'Projects', kind: 'database' })
  await page.reload()
  await page.locator('.home-view').waitFor()
  await click('My tasks')
  await click('Page checklists')
  await page.getByText('Pack water', { exact: true }).waitFor()
  await click('Complete item')
  await page.getByText(/Item completed/).waitFor()
  assert.ok((await call('get', { id: p.id })).blocks[2].props.checked)
  await click('Undo')
  await page.getByText('Pack water', { exact: true }).waitFor()
  await page.getByText('Pack water', { exact: true }).click()
  await page.locator('.page-title').waitFor()
  assert.equal(await page.locator('.page-title').inputValue(), p.title)
  await show(target.id)
  await page.locator('a[href^="folio:"]').first().click()
  await page.waitForFunction((k) => document.querySelector('article')?.dataset.id === k, p.id)
  await event('search')
  await page
    .getByPlaceholder('Search pages, tasks and notes…')
    .fill('https://www.notion.so/Original-title-' + sourceId + '?pvs=4')
  await page.locator('.result').filter({ hasText: p.title }).first().waitFor()
  await page.keyboard.press('Escape')
  console.log('Deep link, inline link, original Notion URL lookup, checklist tick and undo passed')
  await show(db.id)
  await click('Row templates')
  await click('New template')
  await page.locator('.template-hint').waitFor()
  await page.locator('.page-title').fill('Sprint review')
  await page.locator('.bn-editor').first().click()
  await page.keyboard.type('What worked well?')
  await saved()
  await show(db.id)
  await click('Row templates')
  await page.locator('.popover .row').filter({ hasText: 'Sprint review' }).click()
  await page.getByText('What worked well?', { exact: true }).first().waitFor()
  assert.equal(await page.locator('.template-hint').count(), 0)
  assert.equal((await call('index')).pages.filter((v) => v.parent === db.id && !v.template).length, 1)
  console.log('Row template creation and instantiation passed')
  await show(p.id)
  await saved()
  await app.evaluate(({ dialog }, root) => {
    dialog.showSaveDialog = async (_, options) => ({
      canceled: false,
      filePath: root + '/record.' + options.defaultPath.split('.').at(-1),
    })
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root + '/record.zip'] })
  }, root)
  for (const format of ['md', 'html', 'pdf', 'zip']) {
    await click('Page options')
    await click('Export…')
    await page.locator('.modal select').selectOption(format)
    await click('Export')
    await page.getByText('Export saved', { exact: true }).waitFor()
    const file = join(root, 'record.' + format)
    for (let t = 0; t < 40 && !existsSync(file); t++) await page.waitForTimeout(100)
    assert.ok(statSync(file).size > 60, format + ' export must contain data')
    if (format === 'html') {
      const html = readFileSync(file, 'utf8')
      assert.ok(html.includes('<strong>warm coat</strong>'))
      assert.ok(html.includes('data:image/svg+xml;base64,'))
    }
    if (format === 'md') assert.ok(readFileSync(file, 'utf8').includes('- [ ] Pack water'))
    if (format === 'pdf') {
      const check = execFileSync(
        'python3',
        [
          '-c',
          `from Quartz import PDFDocument
from Foundation import NSURL
import sys
p=PDFDocument.alloc().initWithURL_(NSURL.fileURLWithPath_(sys.argv[1]))
s=p.string()
print(p.pageCount(), 'Pack water' in s, 'Weekend walking' in s)`,
          file,
        ],
        { encoding: 'utf8' },
      )
      assert.ok(check.includes('True True'), 'PDF text and title must be visible. Got ' + check)
    }
  }
  console.log('Markdown, self-contained HTML, native PDF text and portable ZIP exports passed')
  await app.evaluate(({ dialog, shell }, root) => {
    dialog.showOpenDialog = async (_, options) => ({
      canceled: false,
      filePaths: [options.properties.includes('openDirectory') ? root : root + '/record.zip'],
    })
    shell.showItemInFolder = () => {}
  }, root)
  await click('Page options')
  await click('Export…')
  await page.locator('.modal select').selectOption('tree')
  await click('Export')
  await page.getByText(/Offline library saved/).waitFor()
  const folder = readdirSync(root).find((name) => name.startsWith('Folio Library'))
  assert.ok(folder && readFileSync(join(root, folder, 'index.html'), 'utf8').includes('Weekend walking'))
  console.log('Offline library export for one section passed')
  const before = (await call('index')).pages.length
  await click('Import')
  await page.waitForFunction((n) => window.folio.run('index').then((i) => i.pages.length > n), before)
  assert.equal((await call('index')).pages.length, before * 2 + 1)
  await click('Settings')
  await click('Take snapshot')
  await page.getByText('Snapshot saved to the Backups folder').waitFor()
  await page.locator('details summary').filter({ hasText: 'Recover a saved snapshot' }).click()
  await page.getByLabel('Saved snapshot').selectOption({ index: 1 })
  await click('Recover copy')
  await page.getByText(/Recovered .* pages into a separate copy/).waitFor()
  assert.equal((await call('index')).pages.length, (before * 2 + 1) * 2 + 1)
  const health = await call('health')
  assert.equal(health.missingLinks.length + health.badFiles.length + health.orphanPages.length, 0)
  assert.deepEqual(errors, [])
  console.log('Settings snapshot recovery and separate ZIP import passed')
} catch (e) {
  await page.screenshot({ path: 'test-results/extended-error.png', scale: 'css' }).catch(() => {})
  throw e
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}
