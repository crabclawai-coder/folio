import { _electron as electron } from 'playwright'
import { mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'folio-paste-'))
const app = await electron.launch({
  ...(process.argv[2] ? { executablePath: resolve(process.argv[2]), args: [] } : { args: ['.'] }),
  env: { ...process.env, FOLIO_HOME: root },
})
const page = await app.firstWindow()
const ui = (op, args) => page.evaluate(([op, args]) => window.folio.run(op, args), [op, args])
const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
const errors = []
try {
  page.setDefaultTimeout(7900)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.locator('.home-view').waitFor()
  const db = await ui('create', {
    title: 'Project tracker',
    kind: 'database',
    db: {
      title: 'Project',
      fields: [
        { name: 'Status', type: 'select', options: ['Planned', 'Done'] },
        { name: 'Due', type: 'date' },
      ],
      views: [{ id: 'v', type: 'table', name: 'All', visible: ['Status', 'Due'] }],
    },
  })
  const created = await ui('create', { title: 'Orange', parent: db.id, props: { Status: 'Planned' } })
  const before = await ui('get', { id: created.id })
  await app.evaluate(
    ({ BrowserWindow }, id) => BrowserWindow.getAllWindows()[0].webContents.send('folio:event', 'open', id),
    db.id,
  )
  await click('Database options')
  await click('Merge CSV or paste rows')
  await page.getByLabel('Spreadsheet file').setInputFiles({
    name: 'Projects.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'Project,Due,Status,Budget\nBlue,15/12/2027,Planned,"£1,620.45"\nOrange,16/12/2027,Done,£9\nGreen,17/12/2027,Done,£56',
    ),
  })
  await click('Preview rows')
  const modal = page.locator('.row-import')
  await modal.locator('.import-errors').waitFor()
  assert.ok(await modal.getByRole('button', { name: /Add 0 rows/ }).isDisabled())
  await modal.getByLabel('Allow DD/MM/YYYY dates').check()
  await modal.getByLabel('Skip repeated titles').check()
  await modal.getByLabel('Map column 4').selectOption('new')
  await modal.getByLabel('Property type 4').selectOption('number')
  const ready = modal.getByRole('button', { name: 'Add 2 rows' })
  await ready.waitFor()
  await modal.locator('button.primary:enabled').waitFor()
  if (process.env.FOLIO_PREVIEW)
    await modal.getByRole('dialog').screenshot({ path: 'build/import-preview.png' })
  await ready.click()
  await modal.waitFor({ state: 'detached' })
  await page.getByLabel('Row title Blue', { exact: true }).waitFor()
  const rows = async () => (await ui('index')).pages.filter((x) => x.parent === db.id)
  const after = await rows()
  assert.equal(after.length, 3)
  assert.equal(after.find((x) => x.title === 'Blue').props.Budget, 1620.45)
  assert.equal(after.find((x) => x.title === 'Blue').props.Due, '2027-12-15')
  assert.equal(after.find((x) => x.title === 'Green').props.Status, 'Done')
  assert.deepEqual(await ui('get', { id: before.id }), before)
  const target = page.getByLabel('Row title Orange', { exact: true })
  await target.focus()
  await target.evaluate((el) => {
    const data = new DataTransfer()
    data.setData('text/plain', 'Red\tDone\t2027-12-20\t18\nPurple\tPlanned\t2027-12-21\t19')
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await modal.waitFor()
  await ready.click()
  await modal.waitFor({ state: 'detached' })
  assert.equal((await rows()).length, 5)
  assert.equal((await rows()).find((x) => x.title === 'Red').props.Budget, 18)
  assert.equal((await rows()).find((x) => x.title === 'Purple').props.Status, 'Planned')
  assert.deepEqual(await ui('get', { id: before.id }), before)
  assert.deepEqual(errors, [])
  console.log('CSV file, warnings, UK dates, currency, duplicate skip, new property and tabular paste passed')
} catch (e) {
  await page.screenshot({ path: 'build/import-preview-error.png' })
  throw e
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}
