import { _electron as electron } from 'playwright'
import { mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'folio-combined-'))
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
  const fields = [
    { name: 'Done', type: 'checkbox' },
    {
      name: 'Label',
      type: 'formula',
      formula:
        'if([Done],style("Ready","green"),link(style("Read","b","blue"),"https://example.org") + " later")',
    },
    { name: 'Time', type: 'number' },
  ]
  const other = await ui('create', {
    title: 'Production',
    kind: 'database',
    db: {
      title: 'Job',
      fields,
      views: [{ id: 'list', name: 'Team', type: 'table', visible: ['Done', 'Label'] }],
    },
  })
  const source = await ui('create', { title: 'Shipping', parent: other.id, props: { Time: 73 } })
  const host = await ui('create', {
    title: 'Overview',
    kind: 'database',
    db: {
      title: 'Task',
      fields,
      views: [
        { id: 'both', name: 'Combined', type: 'combined', sources: [{ database: other.id, view: 'list' }] },
      ],
    },
  })
  await ui('create', { title: 'Design', parent: host.id })
  await page.reload()
  await page.locator('.home-view').waitFor()
  await open(host.id)
  await page.getByLabel('Combined title Shipping').waitFor()
  const row = page.locator('.combined tbody tr').filter({ hasText: 'Production' })
  assert.equal(await row.locator('.formula-link').innerText(), 'Read')
  assert.equal(await row.locator('.formula-link').evaluate((el) => el.style.fontWeight), '700')
  assert.equal(await row.locator('td').last().innerText(), '—')
  await row.getByRole('checkbox').check()
  await row.getByText('Ready').waitFor()
  assert.equal((await ui('get', { id: source.id })).props.Done, true)
  await page.getByLabel('Combined title Shipping').fill('Shipping reviewed')
  await page.getByLabel('Combined title Shipping').press('Enter')
  await page.waitForFunction(
    async (id) => (await window.folio.run('get', { id })).title === 'Shipping reviewed',
    source.id,
  )
  assert.deepEqual(errors, [])
  console.log('Combined database edits, hidden fields and formatted formula links passed')
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}
