import { _electron as electron } from 'playwright'
import { mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'folio-folder-ui-'))
const app = await electron.launch({
  ...(process.argv[2] ? { executablePath: resolve(process.argv[2]), args: [] } : { args: ['.'] }),
  env: { ...process.env, FOLIO_HOME: root },
})
const page = await app.firstWindow()
const ui = (op, args) => page.evaluate(([op, args]) => window.folio.run(op, args), [op, args])
const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
const make = async (name) => {
  await page.getByLabel('Folder name').fill(name)
  await click('Create folder')
  await page.waitForFunction((n) => document.querySelector('.page-title')?.value === n, name)
}
const errors = []
try {
  page.setDefaultTimeout(7000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.locator('.home-view').waitFor()
  const link = await ui('upload', { name: 'Agenda.txt', type: 'text/plain', bytes: [65, 66, 67] })
  const first = await ui('create', {
    title: 'Brief',
    markdown: 'Agenda',
    blocks: [{ id: 'raw-1', type: 'file', props: { name: 'Agenda.txt', url: link }, children: [] }],
  })
  await page.reload()
  await click('Files')
  await click('New folder')
  await make('Reviews')
  await page.getByLabel('Upload folder files').setInputFiles([
    { name: 'Intro.md', mimeType: 'text/markdown', buffer: Buffer.from('# Review') },
    { name: 'Owners.csv', mimeType: 'text/csv', buffer: Buffer.from('Name\nLee\n') },
  ])
  const files = page.locator('.folder-file')
  await files.nth(1).waitFor()
  await click('Add existing')
  await page.getByPlaceholder('Search files and pages').fill('Brief')
  await page.locator('.folder-pick').getByText('Agenda.txt', { exact: false }).click()
  await click('Add 1 file')
  await files.nth(2).waitFor()
  await click('New folder')
  await make('May')
  await click('Parent folder')
  await page.locator('.folder-tile').first().waitFor()
  await page.getByLabel('Select Intro.md').check()
  await click('Move')
  await page.locator('.modal .row').filter({ hasText: 'May' }).first().click()
  await page.waitForFunction(() => document.querySelectorAll('.folder-file').length === 2)
  await page.screenshot({ path: 'build/file-folder.png' })
  await page.locator('.folder-tile').first().click()
  await files.filter({ hasText: 'Intro.md' }).waitFor()
  await click('All files')
  await page.locator('.folder-tile').first().waitFor()
  assert.equal(await page.locator('.attachment-line').count(), 3)
  await click('Add Agenda.txt to folder')
  await page.locator('.modal .row').filter({ hasText: 'May' }).first().click()
  await page.locator('.modal').waitFor({ state: 'detached' })
  const content = await ui('index')
  const folder = content.pages.find((p) => p.folder && p.title === 'May')
  assert.equal((await ui('readFolder', { id: folder.id })).files.length, 2)
  await page.getByPlaceholder('Search by file or page name').fill('May')
  await page.locator('.folder-tile').filter({ hasText: 'May' }).first().click()
  await page.getByLabel('Select Agenda.txt').check()
  await click('Remove')
  await click('Remove from folder')
  await page.waitForFunction(() => document.querySelectorAll('.folder-file').length === 1)
  assert.equal((await ui('get', { id: first.id })).rev, first.rev)
  assert.equal((await ui('attachments', { id: first.id }))[0].url, link)
  await click('Edit as page')
  await page.locator('.bn-editor').waitFor()
  await click('Page options')
  await click('New file folder')
  await make('Details')
  await click('Parent folder')
  await page.locator('.folder-tile').filter({ hasText: 'Details' }).waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'Top-level and nested folders, uploads, existing attachments, file moves, name search and reference removal passed',
  )
} catch (e) {
  await page.screenshot({ path: 'build/file-folder-error.png' }).catch(() => {})
  throw e
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}
