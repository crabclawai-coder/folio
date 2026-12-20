import { _electron as electron } from 'playwright'
import { mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'folio-sprints-'))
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
  const db = await ui('create', {
    kind: 'database',
    title: 'Iterations',
    db: {
      title: 'Task',
      fields: [
        { name: 'Effort', type: 'number' },
        { name: 'Team', type: 'multi_select' },
        { name: 'Done', type: 'checkbox' },
      ],
      views: [{ id: 'a', name: 'Tasks', type: 'table' }],
    },
  })
  const task = await ui('create', {
    parent: db.id,
    title: 'Review brief',
    props: { Effort: 8, Team: ['Amber', 'Blue'] },
  })
  await page.reload()
  await page.locator('.home-view').waitFor()
  await open(db.id)
  await click('Database options')
  await click('Sprints and workload')
  await click('New sprint')
  await page.getByLabel('Capacity', { exact: true }).fill('6')
  await click('Save sprint')
  await click('Start sprint')
  await click('Finish sprint')
  await click('Cancel')
  await page.getByText('Workload settings').click()
  await page.getByLabel('Owner', { exact: true }).selectOption('Team')
  await page.getByLabel('Estimate', { exact: true }).selectOption('Effort')
  await click('Apply workload')
  await page.locator('.plan-panel').getByText('Effort', { exact: true }).waitFor()
  await page.getByLabel('Sprint', { exact: true }).selectOption('')
  await page.locator('.planning-dialog').getByLabel('Select Review brief', { exact: true }).check()
  await page.getByLabel('Move tasks to').selectOption({ label: 'Sprint 1' })
  await click('Suggest balanced selection')
  await page.getByText(/No visible, unblocked/).waitFor()
  assert.equal(
    await page.locator('.planning-dialog').getByLabel('Select Review brief', { exact: true }).isChecked(),
    false,
  )
  await page.locator('.planning-dialog').getByLabel('Select Review brief', { exact: true }).check()
  await click('Move 1 task')
  await page.getByText('over capacity', { exact: false }).waitFor()
  assert.equal(await page.locator('.person-load').count(), 2)
  const state = await ui('sprints', { id: db.id })
  assert.equal(state.cycles[0].stats.people[0].assigned, 4)
  await click('Finish sprint')
  await click('Confirm finish')
  await page.getByText('At close', { exact: false }).waitFor()
  const end = await ui('sprints', { id: db.id })
  assert.equal(end.backlog.total, 1)
  assert.equal(end.rows[0].id, task.id)
  assert.equal(end.cycles[0].snapshot.points, 8)
  assert.deepEqual(errors, [])
  console.log('Sprint planning, workload splitting, assignment, completion and backlog passed')
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}
