import { _electron as electron } from 'playwright'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'folio-advanced-'))
const app = await electron.launch({
  ...(process.argv[2] ? { executablePath: resolve(process.argv[2]), args: [] } : { args: ['.'] }),
  env: { ...process.env, FOLIO_HOME: root },
})
const page = await app.firstWindow()
const ui = (op, args) => page.evaluate(([op, args]) => window.folio.run(op, args), [op, args])
const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
const errors = []
async function open(id) {
  await app.evaluate(
    ({ BrowserWindow }, id) => BrowserWindow.getAllWindows()[0].webContents.send('folio:event', 'open', id),
    id,
  )
  await page.waitForFunction((id) => document.querySelector('article')?.dataset.id === id, id)
}
try {
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(6500)
  await page.locator('.home-view').waitFor()
  const p = await ui('create', { title: 'Season plan', markdown: 'The team travels by train.' })
  const q = await ui('update', { id: p.id, rev: p.rev, patch: { title: 'Winter plan' } })
  const db = new DatabaseSync(join(root, 'workspace.sqlite'))
  const previous = {
    ...p,
    rev: 0,
    locked: true,
    updatedBy: 'Notion snapshot',
    title: 'Old plan',
    props: { Stage: 'Review' },
  }
  db.prepare('INSERT INTO history VALUES(?,?,?,?,?)').run(
    p.id,
    0,
    p.updated,
    previous.updatedBy,
    JSON.stringify(previous),
  )
  db.close()
  const table = await ui('create', {
    title: 'Product tracker',
    kind: 'database',
    db: {
      title: 'Name',
      task: true,
      fields: [
        { name: 'Status', type: 'status', options: ['Open', 'Done'] },
        { name: 'Priority', type: 'select', options: ['High', 'Low'] },
        { name: 'Hours', type: 'number' },
      ],
      views: [{ id: 'tab', type: 'table', name: 'Table' }],
    },
  })
  for (const [title, Status, Priority, Hours] of [
    ['First', 'Open', 'High', 1],
    ['Second', 'Done', 'High', 2],
    ['Third', 'Open', 'Low', 3],
    ['Fourth', 'Open', 'Low', 2],
  ]) {
    await ui('create', { parent: table.id, title, props: { Status, Priority, Hours } })
  }
  await page.reload()
  await page.locator('.home-view').waitFor()
  await open(p.id)
  await click('Page options')
  await click('Version history')
  await page.locator('.revision').nth(1).click()
  await click('Compare with current')
  assert.match(await page.locator('.version-diff .added').first().textContent(), /Winter plan/)
  await click('All versions')
  await page.locator('.revision').filter({ hasText: 'Notion snapshot' }).click()
  await page.getByText('Read-only Notion snapshot.', { exact: false }).waitFor()
  assert.equal(await page.getByText('Restore this version', { exact: true }).count(), 0)
  await click('Save as a separate page')
  await page.waitForFunction(
    () =>
      document.querySelector('.page-title')?.value?.includes('Recovered') ||
      document.querySelector('.page-title')?.textContent?.includes('Recovered'),
  )
  assert.equal((await ui('get', { id: p.id })).rev, q.rev)
  assert.equal((await ui('index')).pages.filter((x) => x.title === 'Old plan · Recovered').length, 1)
  console.log('Revision comparison and independent source recovery passed')
  await open(table.id)
  await click('Filter and sort')
  await click('Add filter')
  const rules = page.locator('.filter-builder.level-1')
  const prop = (idx) => rules.getByLabel('Filter property', { exact: true }).nth(idx)
  await prop(0).selectOption('Status')
  await click('Add filter group')
  const group = page.locator('.filter-builder.level-2')
  await prop(1).selectOption('Priority')
  await group.getByRole('button', { name: 'Add filter', exact: true }).click()
  await prop(2).selectOption('Hours')
  await group.getByLabel('Filter condition', { exact: true }).last().selectOption('greater than')
  await group.getByLabel('Filter value', { exact: true }).last().fill('2')
  assert.equal(await group.getByLabel('Match group conditions').inputValue(), 'or')
  await click('Apply')
  await page.waitForFunction(() => document.querySelectorAll('.db-table tbody tr').length === 2)
  assert.equal(await page.locator('.db-table .open-row[title="Open First"]').count(), 1)
  assert.equal(await page.locator('.db-table .open-row[title="Open Third"]').count(), 1)
  await page.reload()
  await page.locator('.home-view').waitFor()
  await open(table.id)
  await page.waitForFunction(() => document.querySelectorAll('.db-table tbody tr').length === 2)
  await click('Reset')
  await page.waitForFunction(() => document.querySelectorAll('.db-table tbody tr').length === 4)
  console.log('Nested filters, persisted selection and reset passed')
  await click('Database options')
  await click('Sub-items and dependencies')
  await page
    .getByLabel('Parent property', { exact: true })
    .selectOption({ label: 'Add Parent task and Subtasks' })
  await page
    .getByLabel('Depends on property', { exact: true })
    .selectOption({ label: 'Add Depends on and Unblocks' })
  await page.getByLabel('Sub-item display').selectOption('nested')
  await click('Apply')
  await page.getByText('Task links updated', { exact: true }).waitFor()
  await click('Add sub-item to First')
  await page.locator('.page-title').fill('Press release')
  await page.locator('.page-title').press('Enter')
  await page.waitForFunction(() => document.querySelector('.saved')?.textContent?.includes('Saved'))
  await click('Link Depends on')
  await page.locator('.popover .row').filter({ hasText: 'Third' }).first().click()
  await page.locator('.project-links summary').filter({ hasText: 'Waiting on 1' }).waitFor()
  await page.locator('.project-links summary').click()
  await page.locator('.plan-item').filter({ hasText: 'Third' }).waitFor()
  await page.locator('.plan-item').filter({ hasText: 'First' }).waitFor()
  await open(table.id)
  await page.waitForFunction(() => document.querySelectorAll('.db-table tbody tr').length === 5)
  assert.equal(await page.locator('.open-row').nth(1).getAttribute('title'), 'Open Press release')
  await click('Collapse First')
  await page.waitForFunction(() => document.querySelectorAll('.db-table tbody tr').length === 4)
  await click('Expand First')
  await page.waitForFunction(() => document.querySelectorAll('.db-table tbody tr').length === 5)
  await click('My tasks')
  await click('Task status')
  await page.locator('.popover .row').filter({ hasText: 'Blocked' }).first().click()
  await page.locator('.task-line').filter({ hasText: 'Press release' }).waitFor()
  assert.equal(await page.locator('.task-line').count(), 1)
  console.log(
    'Added a sub-item, assigned a dependency, nested and expanded a table, and found the blocker in My tasks',
  )
  await page.locator('aside nav button').first().click()
  await click('Filters')
  await page.getByLabel('Search location').selectOption(table.id)
  await page.getByLabel('Titles only').check()
  await page.getByLabel('Search workspace').fill('"Press release"')
  // The previous unfiltered results also contain the target while search is pending.
  await page.waitForFunction(() => document.querySelectorAll('.result').length === 1)
  await page.locator('.result').filter({ hasText: 'Press release' }).waitFor()
  assert.equal(await page.locator('.result').count(), 1)
  await click('Clear filters')
  const block = 'folio://page/' + p.id + '#' + p.blocks[0].id
  await page.getByLabel('Search workspace').fill(block)
  await page.locator('.result').filter({ hasText: 'Winter plan' }).click()
  await page.locator('.linked-highlight').waitFor()
  assert.ok((await page.locator('.linked-highlight').first().textContent()).includes('travels by train'))
  console.log('Scoped title search and direct block links passed')
  await open(table.id)
  await click('Search database')
  await page.getByPlaceholder('Search rows').fill('Third')
  await page.waitForFunction(() => document.querySelectorAll('.db-table tbody tr').length === 1)
  await page.locator('.table-scroll').evaluate((el) => (el.scrollLeft = 128))
  const pos = await page.locator('.table-scroll').evaluate((el) => el.scrollLeft)
  await click('Side peek Third')
  const peek = page.locator('.peek-document')
  await peek.locator('.bn-editor').click()
  await page.keyboard.type('Keep the project table open')
  await click('Centre peek')
  await page.locator('.peek-layer.centre').waitFor()
  await click('Close peek')
  assert.equal(await page.getByPlaceholder('Search rows').inputValue(), 'Third')
  assert.equal(await page.locator('.table-scroll').evaluate((el) => el.scrollLeft), pos)
  await click('Clear search')
  await page.waitForFunction(() => document.querySelectorAll('.db-table tbody tr').length === 5)
  await click('Side peek First')
  await click('Next record')
  await peek.locator('.page-title').waitFor()
  assert.equal(await peek.locator('.page-title').inputValue(), 'Press release')
  await click('Previous record')
  await peek.locator('.page-title').waitFor()
  assert.equal(await peek.locator('.page-title').inputValue(), 'First')
  await page.keyboard.press('Escape')
  await page.locator('.peek-layer').waitFor({ state: 'detached' })
  const third = (await ui('index')).pages.find((x) => x.title === 'Third')
  assert.ok(
    JSON.stringify((await ui('get', { id: third.id })).blocks).includes('Keep the project table open'),
  )
  assert.equal((await ui('get', { id: table.id })).blocks.length, 0)
  console.log(
    'Side and centre peek, row navigation, immediate save and retained table search and scroll passed',
  )
  assert.deepEqual(errors, [])
} catch (error) {
  await page.screenshot({ path: 'build/advanced-error.png', scale: 'css' }).catch(() => {})
  throw error
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}
