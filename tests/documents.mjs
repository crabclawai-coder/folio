import { _electron as electron } from 'playwright'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'folio-reader-'))
const app = await electron.launch({
  ...(process.argv[2] ? { executablePath: resolve(process.argv[2]), args: [] } : { args: ['.'] }),
  env: { ...process.env, FOLIO_HOME: root },
})
const page = await app.firstWindow()
const ui = (op, args) => page.evaluate(([op, args]) => window.folio.run(op, args), [op, args])
const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
const errors = []
const upload = (name, bytes) =>
  page.evaluate(
    ([name, base64]) =>
      window.folio.run('upload', { name, bytes: Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0)) }),
    [name, bytes.toString('base64')],
  )
const extract = (url) => ui('extractText', { id: new URL(url).pathname.split('/')[1] })
const go = async (id) => {
  await app.evaluate(
    ({ BrowserWindow }, id) => BrowserWindow.getAllWindows()[0].webContents.send('folio:event', 'open', id),
    id,
  )
  await page.waitForFunction((id) => document.querySelector('article')?.dataset.id === id, id)
}
try {
  page.setDefaultTimeout(12000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.locator('.home-view').waitFor()
  const plan = await ui('create', {
    title: 'Redbridge Observatory',
    markdown: 'Our launch manager is Abigail. Keep the briefing short.',
  })
  await go(plan.id)
  await page.getByText('Our launch manager is Abigail.', { exact: false }).first().waitFor()
  const pdf = await app.evaluate(async ({ BrowserWindow }) =>
    (
      await BrowserWindow.getAllWindows()[0].webContents.printToPDF({ pageSize: 'A4', printBackground: true })
    ).toString('base64'),
  )
  const doc = await upload('Plan.pdf', Buffer.from(pdf, 'base64'))
  const scan = await upload('Project proof.png', readFileSync('docs/images/editor.png'))
  const facts = await upload(
    'Costing.md',
    Buffer.from('Budget code for Redbridge is CEDAR-97. The cost was £72.'),
  )
  const bad = await upload('Unreadable.pdf', Buffer.from('No PDF'))
  const detached = await upload('Not attached.txt', Buffer.from('Content'))
  await ui('create', {
    title: 'Planning documents',
    markdown: [doc, facts, scan, bad].map((url, i) => '[File ' + i + '](' + url + ')').join('\n\n'),
  })
  const evidence = await extract(doc)
  assert.match(evidence.text, /Abigail/i)
  assert.equal(evidence.recognised, 0)
  assert.match((await extract(facts)).text, /£72/)
  await assert.rejects(extract(bad), /could not be read/)
  await assert.rejects(extract(detached), /current Folio page/)
  const cli = resolve(process.argv[3] || 'dist/folio-cli.cjs')
  const info = JSON.parse(
    execFileSync(process.execPath, [cli, 'call', 'extract_attachment_text'], {
      input: JSON.stringify({ file_id: doc }),
      env: { ...process.env, FOLIO_HOME: root },
      encoding: 'utf8',
    }),
  )
  assert.match(info.text, /Abigail/)
  console.log('Native PDF, UTF-8 text, invalid and unattached files and local MCP succeeded')
  await page.reload()
  await page
    .locator('aside nav button')
    .filter({ hasText: /^Files/ })
    .click()
  await page.locator('.file-title').filter({ hasText: 'Project proof.png' }).click()
  await click('Extract text')
  const recognised = page.getByLabel('Extracted text')
  await recognised.waitFor({ timeout: 71000 })
  assert.match(await recognised.inputValue(), /Product launch/i)
  await recognised.fill('Paper trail for Redbridge.')
  await click('Save as page')
  await page.getByText('Paper trail for Redbridge.', { exact: true }).first().waitFor()
  const original = await ui('get', { id: plan.id })
  assert.equal(original.rev, 1)
  console.log('On-device image recognition, review and save to a separate page succeeded')
  await go(plan.id)
  await page.locator('aside nav button').filter({ hasText: 'Ask Glimmer' }).click()
  await click('Choose sources')
  const picker = page.getByRole('dialog', { name: 'Choose sources' })
  await picker.getByRole('button', { name: 'Files', exact: true }).click()
  await picker.getByLabel('Filter sources').fill('Costing')
  await picker.locator('.source-choice').filter({ hasText: 'Costing.md' }).click()
  if (process.env.FOLIO_PREVIEW) await picker.screenshot({ path: 'build/sources-example.png' })
  await click('Use sources')
  assert.equal(await page.locator('.ai-compose .picked-sources button').count(), 2)
  if (process.env.FOLIO_AI) {
    const compose = page.getByRole('textbox', { name: 'Ask Glimmer' })
    await compose.fill(
      'What are the launch manager’s first name and budget code? Just these two details with citations.',
    )
    await compose.press('Enter')
    await page.locator('.ai-working').waitFor()
    await page.waitForFunction(() => document.querySelector('.exchange p,.side-panel .danger'), null, {
      timeout: 350000,
    })
    assert.equal(await page.locator('.side-panel .danger').count(), 0)
    const reply = await page.locator('.exchange p').textContent()
    assert.match(reply, /Abigail/i)
    assert.match(reply, /CEDAR.?\s?97/i)
    assert.equal(await page.locator('.source').count(), 2)
    await page.locator('.source').filter({ hasText: 'Costing.md' }).click()
    await page.getByRole('dialog', { name: 'Costing.md' }).waitFor()
    await page.getByRole('dialog', { name: 'Costing.md' }).getByLabel('Close').click()
    await click('Save chat')
    await click('Open chat')
    await page.locator('.page-files').click()
    await page.locator('.popover button').filter({ hasText: 'Costing.md' }).click()
    await page
      .getByRole('dialog', { name: 'Costing.md' })
      .getByText(/CEDAR-97/)
      .waitFor()
    await page.getByRole('dialog', { name: 'Costing.md' }).getByLabel('Close').click()
    await page.locator('.inline-page button').filter({ hasText: 'Redbridge Observatory' }).click()
    await page.waitForFunction((id) => document.querySelector('article')?.dataset.id === id, plan.id)
    console.log(
      'Glimmer correctly combined the selected page and attachment, cited both and saved a chat with the file',
    )
  } else {
    await click('Remove Costing.md')
    await click('Remove Redbridge Observatory')
    assert.equal(await page.getByLabel('AI context').inputValue(), 'none')
    console.log('Manual source selection and removal succeeded')
  }
  assert.deepEqual(errors, [])
} catch (e) {
  await page.screenshot({ path: 'build/reader-error.png' })
  throw e
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}
