import { _electron as electron } from 'playwright'
import { mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'folio-reports-'))
const app = await electron.launch({
  ...(process.argv[2] ? { executablePath: resolve(process.argv[2]), args: [] } : { args: ['.'] }),
  env: { ...process.env, FOLIO_HOME: root },
})
const page = await app.firstWindow()
const ui = (op, args) => page.evaluate(([op, args]) => window.folio.run(op, args), [op, args])
const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
const open = (id) =>
  app.evaluate(
    ({ BrowserWindow }, id) => BrowserWindow.getAllWindows()[0].webContents.send('folio:event', 'open', id),
    id,
  )
const errors = []
try {
  page.setDefaultTimeout(6000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.locator('.home-view').waitFor()
  const make = async (title, views) =>
    ui('create', {
      kind: 'database',
      title,
      db: {
        title: 'Name',
        fields: [
          { name: 'Status', type: 'select', options: ['Done', 'Open'] },
          { name: 'Hours', type: 'number' },
          { name: 'Area', type: 'select' },
        ],
        views,
      },
    })
  const host = await make('Weekly review', [
    { id: 'report', name: 'Overview', type: 'dashboard', group: 'Status' },
    {
      id: 'plot',
      name: 'Work',
      type: 'chart',
      metric: 'Hours',
      chart: 'columns',
      group: 'Status',
      splitBy: 'Area',
      stacked: true,
    },
  ])
  const clients = await make('Projects', [
    { id: 'fresh', name: 'Active', type: 'table', filters: [{ field: 'Status', op: 'is', value: 'Open' }] },
  ])
  for (const parent of [host.id, clients.id])
    for (const [title, Status, Hours] of [
      ['Launch', 'Done', -4],
      ['Design', 'Open', 14],
      ['Review', 'Open', 8],
    ])
      await ui('create', { parent, title, props: { Status, Hours, Area: Hours === 8 ? 'East' : 'West' } })
  await page.reload()
  await page.locator('.home-view').waitFor()
  await open(host.id)
  await click('Edit dashboard')
  await click('Add widget')
  const win = page.getByRole('dialog', { name: 'Edit widget' })
  await win.getByLabel('Widget title').fill('Open project hours')
  await win.getByLabel('Database', { exact: true }).selectOption(clients.id)
  await win.getByLabel('Source view').selectOption('fresh')
  await win.getByLabel('Display').selectOption('number')
  await win.getByLabel('Measure').selectOption('Hours')
  await click('Keep widget')
  await click('Save dashboard')
  const widget = page.locator('.report-widget').filter({ hasText: 'Open project hours' })
  await widget.getByText('22', { exact: true }).waitFor()
  await widget.locator('.plot-number').click()
  assert.equal(await page.locator('[role=dialog] tbody tr').count(), 2)
  await click('Close')
  await page.screenshot({ path: 'build/report-screen.png' })
  await page.locator('.view-tabs button[title=Work]').click()
  await page.locator('.report-graphic').waitFor()
  await page.locator('.comparison [aria-label="Open · East · 8"]').click()
  await page.locator('[role=dialog] tbody').getByText('Review').waitFor()
  assert.equal(await page.locator('[role=dialog] tbody tr').count(), 1)
  await click('Close')
  await page.locator('.plot-row').filter({ hasText: 'Done' }).click()
  await page.locator('[role=dialog] tbody').getByText('Launch').waitFor()
  await click('Close')
  await app.evaluate(
    ({ dialog }, name) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: name })
    },
    join(root, 'chart.png'),
  )
  await click('Export chart as PNG')
  await page.getByText('Chart saved', { exact: true }).first().waitFor()
  const { readFileSync } = await import('node:fs')
  assert.equal(readFileSync(join(root, 'chart.png')).readUInt32BE(0), 0x89504e47)
  assert.deepEqual(errors, [])
  console.log('Cross-database dashboard, filtered totals, record drilldown and PNG export passed')
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}
