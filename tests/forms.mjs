import { _electron as electron } from 'playwright'
import { mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'folio-forms-'))
const app = await electron.launch({
  ...(process.argv[2] ? { executablePath: resolve(process.argv[2]), args: [] } : { args: ['.'] }),
  env: { ...process.env, FOLIO_HOME: root },
})
const page = await app.firstWindow()
const ui = (op, args) => page.evaluate(([op, args]) => window.folio.run(op, args), [op, args])
const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
const errors = []
try {
  page.setDefaultTimeout(6800)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.locator('.home-view').waitFor()
  const db = await ui('create', {
    title: 'Project requests',
    kind: 'database',
    db: {
      title: 'Project',
      fields: [
        { name: 'Topic', type: 'select', options: ['General', 'Budget'] },
        { name: 'Context', type: 'text' },
        { name: 'Contact', type: 'email' },
        { name: 'Owner', type: 'text' },
        { name: 'Reference', type: 'id' },
      ],
      views: [
        { id: 'new', name: 'Request form', type: 'form' },
        { id: 'log', name: 'Responses', type: 'table' },
      ],
    },
  })
  await app.evaluate(
    ({ BrowserWindow }, id) => BrowserWindow.getAllWindows()[0].webContents.send('folio:event', 'open', id),
    db.id,
  )
  await click('Edit form')
  const menu = page.getByRole('dialog', { name: 'View settings' })
  await menu.getByLabel('Form heading').fill('How can we help?')
  await menu.getByLabel('Description').fill('Tell us about your project and the help you need.')
  await menu.getByLabel('Submit button').fill('Add request')
  await menu.getByLabel('Confirmation message').fill('Your request is in the project log.')
  await menu.getByLabel('Require Topic').check()
  await menu.getByLabel('Require Context').check()
  await menu.getByLabel('Label for Context').fill('Budget details')
  await menu.getByLabel('Label for Contact').fill('Email for follow-up')
  const row = menu.locator('.form-config').filter({ has: page.getByText('Context', { exact: true }) })
  await row.locator('summary').click()
  await menu.getByLabel('Help for Context').fill('Include your estimate and currency.')
  await row.getByLabel('Long answer').check()
  await row.getByLabel('Show Context when').selectOption('Topic')
  await row.getByLabel('Show Context for answer').selectOption('Budget')
  await click('Hide Owner')
  await click('Move Context up')
  assert.ok(await menu.getByText(/choose a valid option/i).count())
  assert.equal(await menu.getByRole('button', { name: 'Apply', exact: true }).isDisabled(), true)
  await click('Move Context down')
  await click('Apply')
  const form = page.locator('.form-view')
  await form.getByText('How can we help?').waitFor()
  assert.equal(await form.getByText('Owner').count(), 0)
  await form.getByPlaceholder('Your answer').fill('Spring review')
  const topic = form.getByLabel('Topic')
  const submit = form.getByRole('button', { name: 'Add request' })
  assert.ok(await submit.isDisabled())
  await topic.selectOption('Budget')
  assert.ok(await submit.isDisabled())
  const details = form.getByRole('textbox', { name: 'Budget details' })
  await details.fill('Temporary answer, should be omitted')
  assert.equal(await submit.isDisabled(), false)
  await topic.selectOption('General')
  assert.equal(await details.count(), 0)
  await topic.selectOption('Budget')
  assert.equal(await details.inputValue(), '')
  if (process.env.FOLIO_PREVIEW) await form.screenshot({ path: 'build/example-questionnaire.png' })
  await topic.selectOption('General')
  await form.getByRole('textbox', { name: 'Email for follow-up' }).fill('incorrect')
  await submit.click()
  await form.getByRole('alert').waitFor()
  assert.equal((await ui('index')).pages.filter((x) => x.parent === db.id).length, 0)
  await form.getByRole('textbox', { name: 'Email for follow-up' }).fill('alex@example.org')
  await submit.click()
  await form.getByText('Your request is in the project log.').waitFor()
  const response = (await ui('index')).pages.filter((x) => x.parent === db.id)
  assert.equal(response.length, 1)
  assert.deepEqual(response[0].props, { Topic: 'General', Contact: 'alex@example.org' })
  await click('Submit another')
  assert.equal(await form.getByPlaceholder('Your answer').inputValue(), '')
  await page.reload()
  await page.locator('aside .tree').filter({ hasText: 'Project requests' }).first().click()
  await page.locator('.view-tabs button[title="Responses"]').click()
  const record = page.getByLabel('Row title Spring review', { exact: true })
  await record.waitFor()
  assert.equal(await record.inputValue(), 'Spring review')
  assert.deepEqual(errors, [])
  console.log('Form designer, conditional and required answers, invalid input, storage and reopening passed')
} catch (e) {
  await page.screenshot({ path: 'build/form-error.png' })
  throw e
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}
