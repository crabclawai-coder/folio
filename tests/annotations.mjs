import { _electron as electron } from 'playwright'
import { mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'folio-annotation-'))
const app = await electron.launch({
  ...(process.argv[2] ? { executablePath: resolve(process.argv[2]), args: [] } : { args: ['.'] }),
  env: { ...process.env, FOLIO_HOME: root },
})
const page = await app.firstWindow()
const ui = (op, args) => page.evaluate(([o, a]) => window.folio.run(o, a), [op, args])
const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
const errors = []
try {
  page.setDefaultTimeout(7500)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.locator('.home-view').waitFor()
  const p = await ui('create', {
    title: 'Editorial checks',
    markdown:
      '## North workshop\n\nWe are planning a follow-up this week.\n\n## South workshop\n\nWe are **planning a follow-up** this week.',
  })
  await page.reload()
  await page.locator('aside .tree').filter({ hasText: 'Editorial checks' }).first().click()
  const passage = page.locator('.bn-editor strong').filter({ hasText: 'planning a follow-up' })
  await passage.waitFor()
  await passage.evaluate((el) => {
    el.closest('.bn-editor').focus()
    const range = document.createRange()
    range.selectNodeContents(el)
    const s = getSelection()
    s.removeAllRanges()
    s.addRange(range)
    document.dispatchEvent(new Event('selectionchange'))
  })
  await app.evaluate(({ Menu }) => {
    const items = Menu.getApplicationMenu().items.flatMap((x) => x.submenu?.items ?? [])
    const command = items.find((x) => x.label === 'Comment on selection')
    if (command.accelerator !== 'CmdOrCtrl+Shift+M') throw Error('Missing keyboard shortcut')
    command.click()
  })
  await page.locator('.compose blockquote').filter({ hasText: 'planning a follow-up' }).waitFor()
  const box = page.getByPlaceholder('Add a local comment…')
  await box.fill('Add a specific day')
  await page.getByLabel('Suggest an edit').check()
  await page.getByPlaceholder('Replacement text').fill('meeting on Thursday')
  await click('Post')
  await page.locator('.annotation-rail button').waitFor()
  assert.equal((await ui('index')).comments[0].block, p.blocks[3].id)
  assert.deepEqual(
    await page.evaluate(() => [...CSS.highlights.get('folio-quote')].map((range) => range.toString())),
    ['planning a follow-up'],
  )
  await click('Edit comment')
  await page.getByLabel('Comment text').fill('Confirm Thursday at the south workshop')
  await click('Save edit')
  await click('Reply')
  await box.fill('Agreed.')
  await click('Post')
  await page.locator('.replies .note').waitFor()
  await click('Close panel')
  await click('Open 1 discussion')
  await page.locator('.thread.active-thread').waitFor()
  await page.getByTitle('Show in page', { exact: true }).first().click()
  await page.locator('.linked-highlight').waitFor()
  if (process.env.FOLIO_PREVIEW) await page.screenshot({ path: 'build/inline-comments.png' })
  await click('Apply')
  await page
    .getByText(/meeting on Thursday/)
    .first()
    .waitFor()
  await page.locator('.annotation-rail button').waitFor({ state: 'detached' })
  const read = await ui('get', { id: p.id })
  assert.match(read.blocks[1].content[0].text, /planning a follow-up/)
  assert.equal(read.blocks[3].content[1].text, 'meeting on Thursday')
  assert.equal(read.blocks[3].content[1].styles.bold, true)
  assert.equal(read.rev, 2)
  const threads = (await ui('index')).comments
  assert.equal(threads.length, 2)
  assert.ok(threads.every((c) => c.resolved))
  assert.equal(threads[0].text, 'Confirm Thursday at the south workshop')
  await click('Resolved')
  await page.locator('.replies .note').waitFor()
  await click('Reopen')
  await click('Open')
  await page.locator('.thread').waitFor()
  assert.equal(await page.getByRole('button', { name: 'Apply', exact: true }).count(), 0)
  assert.ok((await ui('index')).comments.every((c) => !c.resolved))
  assert.deepEqual(errors, [])
  console.log(
    'Quoted navigation, highlights, repeated text, thread editing, replies, anchored acceptance and resolution passed',
  )
} catch (e) {
  await page.screenshot({ path: 'build/inline-error.png' })
  console.log('Renderer errors', errors)
  throw e
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}
