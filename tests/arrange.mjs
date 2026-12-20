import { _electron as electron } from 'playwright'
import { mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'folio-arrange-'))
const app = await electron.launch({
  ...(process.argv[2] ? { executablePath: resolve(process.argv[2]), args: [] } : { args: ['.'] }),
  env: { ...process.env, FOLIO_HOME: root },
})
const page = await app.firstWindow()
const ui = (op, args) => page.evaluate(([op, args]) => window.folio.run(op, args), [op, args])
const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
const view = (name) => page.locator('.view-tabs button[title="' + name + '"]').click()
const errors = []
try {
  page.setDefaultTimeout(6500)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.locator('.home-view').waitFor()
  const db = await ui('create', {
    title: 'Choices',
    kind: 'database',
    db: {
      title: 'Title',
      fields: [
        { name: 'Hours', type: 'number' },
        { name: 'Tags', type: 'multi_select', options: ['A', 'B', 'C'] },
      ],
      views: [
        { id: 'tab', type: 'table', name: 'Table' },
        { id: 'brd', type: 'board', name: 'Board', group: 'Tags' },
        { id: 'lanes', type: 'board', name: 'Lanes', group: 'Tags', subgroup: 'Hours' },
      ],
    },
  })
  const entries = []
  for (const title of ['One', 'Two', 'Three', 'Four'])
    entries.push(
      await ui('create', {
        parent: db.id,
        title,
        props: { Hours: entries.length + 1, Tags: title === 'One' ? ['A', 'B'] : ['B'] },
      }),
    )
  await page.reload()
  await page.locator('.home-view').waitFor()
  await app.evaluate(
    ({ BrowserWindow }, id) => BrowserWindow.getAllWindows()[0].webContents.send('folio:event', 'open', id),
    db.id,
  )
  const checkOrder = async (order) =>
    page.waitForFunction(
      (s) =>
        Array.from(document.querySelectorAll('.db-table .open-row'), (el) => el.title.slice(5)).join(' ') ==
        s,
      order,
    )
  await checkOrder('One Two Three Four')
  const reorder = (name) => page.getByRole('button', { name: 'Reorder ' + name, exact: true })
  await reorder('Three').press('ArrowUp')
  await checkOrder('One Three Two Four')
  await reorder('Four').dragTo(page.locator('.db-table tbody tr').first(), {
    targetPosition: { x: 43, y: 4 },
  })
  await checkOrder('Four One Three Two')
  await page
    .locator('.db-table th')
    .nth(2)
    .dragTo(page.locator('.db-table th').nth(1), { targetPosition: { x: 10, y: 12 } })
  await page.waitForFunction(() => document.querySelectorAll('.db-table th')[1].innerText.includes('Tags'))
  assert.deepEqual((await ui('get', { id: db.id })).db.views[0].visible, ['Tags', 'Hours'])
  console.log('Row handles and column drag saved their view order')
  await view('Table')
  await page.getByText('Conditional colour', { exact: true }).click()
  await click('Add colour rule')
  const option = page.locator('.colour-rule')
  await option.getByLabel('Filter property').selectOption('Hours')
  await option.getByLabel('Filter condition').selectOption('greater than')
  await option.getByLabel('Filter value').fill('2')
  await option.getByLabel('Row colour').selectOption('green')
  await page.getByLabel('Freeze title column').uncheck()
  await click('Apply')
  await page.waitForFunction(
    () => document.querySelectorAll('.db-table.unpinned tr.highlighted.green').length === 2,
  )
  await checkOrder('Four One Three Two')
  await page.getByLabel('Select visible rows').check()
  assert.equal(await page.locator('.bulk b').textContent(), '4 selected')
  await click('Clear selection')
  await view('Board')
  const column = (key) =>
    page.locator('.column').filter({ has: page.locator('.column-title .tag[title="' + key + '"]') })
  await column('A').locator('.db-card').first().dragTo(column('C'))
  await column('C').locator('.db-card').first().waitFor()
  assert.deepEqual((await ui('get', { id: entries[0].id })).props.Tags, ['B', 'C'])
  assert.equal(await column('B').locator('.db-card').count(), 4)
  await view('Table')
  await checkOrder('Four One Three Two')
  await view('Lanes')
  await page.locator('.swimlanes').waitFor()
  const lane = (n) =>
    page.locator('.swimlanes details').filter({ has: page.locator('summary').filter({ hasText: n + ' ·' }) })
  const slot = (n, key) =>
    lane(n)
      .locator('.column')
      .filter({ has: page.locator('.column-title .tag[title="' + key + '"]') })
  await slot(1, 'C').locator('.db-card').first().dragTo(slot(2, 'A'))
  await slot(2, 'A').locator('.db-card').first().waitFor()
  const moved = await ui('get', { id: entries[0].id })
  assert.deepEqual(moved.props.Tags, ['B', 'A'])
  assert.equal(moved.props.Hours, 2)
  assert.deepEqual(errors, [])
  console.log('Colour rules, column freezing, selection, and preserving other tags on a board drag passed')
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}
