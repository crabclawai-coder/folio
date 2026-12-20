import { _electron as electron } from 'playwright'
import { mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'folio-fill-test-'))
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
  page.setDefaultTimeout(7000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.locator('.home-view').waitFor()
  const project = await ui('create', {
    kind: 'database',
    title: 'Field notes',
    db: {
      title: 'Name',
      fields: [
        {
          name: 'Topic',
          type: 'select',
          options: ['Food', 'Travel', 'Design'],
          autofill: { task: 'categorise' },
        },
        { name: 'Summary', type: 'text' },
      ],
      views: [{ id: 'table', name: 'Table', type: 'table' }],
    },
  })
  const train = await ui('create', {
    title: 'The night train',
    markdown: 'We took the overnight train from London to Inverness and booked a hotel.',
    parent: project.id,
  })
  const soup = await ui('create', {
    title: 'New recipe',
    markdown: 'The tomato soup needs fresh basil, cream and a little salt before serving.',
    parent: project.id,
  })
  const poster = await ui('create', {
    title: 'Concert poster',
    props: { Topic: 'Design' },
    parent: project.id,
  })
  await page.reload()
  await page.locator('.home-view').waitFor()
  await open(project.id)
  await click('Database options')
  await page.getByText('Autofill with Glimmer', { exact: true }).last().click()
  const dlg = page.getByRole('dialog', { name: 'Autofill with Glimmer' })
  await dlg.waitFor()
  assert.equal(await dlg.getByLabel('Property to fill').inputValue(), 'Topic')
  assert.equal(await dlg.locator('.fill-choices input:checked').count(), 2)
  assert.equal(await dlg.getByLabel('Concert poster').count(), 0)
  await dlg.getByLabel('Include cells with existing values').check()
  assert.equal(await dlg.getByLabel('Concert poster').isChecked(), false)
  await dlg.getByLabel('Include cells with existing values').uncheck()
  await dlg.getByLabel('Property to fill').selectOption('Summary')
  await dlg.getByLabel('Task', { exact: true }).selectOption('translate')
  await click('Preview suggestions')
  await dlg.getByRole('alert').filter({ hasText: 'language' }).waitFor()
  await dlg.getByLabel('Property to fill').selectOption('Topic')
  await page.screenshot({ path: 'build/autofill-options.png' })
  if (process.env.FOLIO_AI === '1') {
    await click('Preview suggestions')
    await dlg.locator('.fill-review,[role="alert"]').first().waitFor({ timeout: 180000 })
    if (await dlg.getByRole('alert').count()) throw Error(await dlg.getByRole('alert').textContent())
    assert.equal(await dlg.getByLabel('Suggestion for The night train').inputValue(), 'Travel')
    assert.equal(await dlg.getByLabel('Suggestion for New recipe').inputValue(), 'Food')
    assert.equal((await ui('get', { id: train.id })).props.Topic ?? null, null)
    await dlg.locator('summary').first().click()
    assert.match(await dlg.locator('details[open]').textContent(), /Inverness|basil/)
    await page.screenshot({ path: 'build/autofill-review.png' })
    await dlg.getByLabel('New recipe', { exact: true }).uncheck()
    await click('Apply 1 change')
    await dlg.waitFor({ state: 'hidden' })
    assert.equal((await ui('get', { id: train.id })).props.Topic, 'Travel')
    assert.equal((await ui('get', { id: soup.id })).props.Topic ?? null, null)
    console.log('Real Glimmer returned two matching labels and only the accepted one was applied')
  } else await click('Cancel')
  await page.locator('.db-table tbody input[type=checkbox]').first().check()
  await page.locator('.bulk').getByText('Autofill').click()
  await dlg.getByLabel('Property to fill').selectOption('Summary')
  assert.equal(await dlg.locator('.fill-choices input:checked').count(), 1)
  await click('Cancel')
  assert.equal((await ui('get', { id: poster.id })).props.Topic, 'Design')
  await page.locator('th button[title="Add property"]').click()
  const field = page.getByRole('dialog', { name: 'New property' })
  await field.getByPlaceholder('Property name').fill('Decisions')
  await field.getByLabel('Glimmer autofill').selectOption('custom')
  await field.getByLabel('Instruction', { exact: true }).fill('List the confirmed decisions')
  await field.getByRole('button', { name: 'Add property', exact: true }).click()
  await field.waitFor({ state: 'hidden' })
  assert.equal((await ui('get', { id: project.id })).db.fields.at(-1).autofill.task, 'custom')
  assert.deepEqual(errors, [])
  console.log('Autofill selection, preview controls, saved instructions and protected existing values passed')
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}
