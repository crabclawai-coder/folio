import { _electron as electron } from 'playwright'
import { mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'folio-tabbed-'))
const app = await electron.launch({
  ...(process.argv[2] ? { executablePath: resolve(process.argv[2]), args: [] } : { args: ['.'] }),
  env: { ...process.env, FOLIO_HOME: root },
})
const page = await app.firstWindow()
const ui = (op, args) => page.evaluate(([o, a]) => window.folio.run(o, a), [op, args])
const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
const errors = []

const section = (name) => page.getByRole('tab', { name, exact: true })
const navigate = (url) =>
  app.evaluate(
    ({ BrowserWindow }, id) => BrowserWindow.getAllWindows()[0].webContents.send('folio:event', 'open', id),
    url,
  )
try {
  page.setDefaultTimeout(6000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.locator('.home-view').waitFor()
  const panel = (name, text) => ({
    type: 'tabPanel',
    content: [{ type: 'text', text: name, styles: {} }],
    children: [{ type: 'paragraph', content: [{ type: 'text', text, styles: {} }] }],
  })
  const p = await ui('create', {
    title: 'Field visits',
    blocks: [
      {
        type: 'tabGroup',
        children: [
          panel('Before you go', 'Pack a torch and a notebook.'),
          panel('On site', 'Inspect the access points.'),
          panel('On return', 'Record the findings.'),
        ],
      },
      { type: 'paragraph', content: [{ type: 'text', text: 'Next section', styles: {} }] },
    ],
  })
  const group = p.blocks[0]
  await page.reload()
  await page.locator('aside .tree').filter({ hasText: 'Field visits' }).first().click()
  const text = (value) => page.getByText(value, { exact: true }).first()
  await section('Before you go').waitFor()
  await text('Pack a torch and a notebook.').waitFor()
  await text('Inspect the access points.').waitFor({ state: 'hidden' })
  await section('On site').click()
  await text('Inspect the access points.').waitFor()
  assert.equal(await text('Pack a torch and a notebook.').isVisible(), false)
  await section('On site').focus()
  await page.keyboard.press('ArrowRight')
  await text('Record the findings.').waitFor()
  if (process.env.FOLIO_PREVIEW) await page.screenshot({ path: 'build/page-tabs.png' })
  assert.equal((await ui('get', { id: p.id })).rev, 1)
  await click('Show all and edit tab titles')
  await text('Pack a torch and a notebook.').waitFor()
  await click('Move selected tab left')
  await page.waitForFunction(
    () => document.querySelectorAll('.doc-tab-rail [role=tab]')[1]?.textContent === 'On return',
  )
  await click('Show one tab')
  await click('Add tab')
  await section('Tab 4').waitFor()
  await page.locator('.node-tabPanel + .bn-block-group .bn-inline-content:visible').first().click()
  await page.keyboard.type('Print the final report.')
  await page.waitForFunction(() => document.querySelector('.saved')?.textContent.includes('Saved'))
  const updated = await ui('get', { id: p.id })
  const changed = updated.blocks.find((b) => b.id === group.id)
  assert.equal(changed.children[3].children[0].content[0].text, 'Print the final report.')
  assert.equal(changed.children[1].id, group.children[2].id)
  const linked = group.children[1].children[0]
  await navigate('folio://page/' + p.id + '#' + linked.id)
  await page.locator('.linked-highlight:visible').first().waitFor()
  await text('Inspect the access points.').waitFor()
  await click('New page')
  await page.locator('.page-title').fill('Tabbed note')
  await page.locator('.page-title').press('Enter')
  await page.locator('.bn-editor').first().click()
  await page.keyboard.type('/tabs')
  await page.getByText('Tabs', { exact: true }).first().waitFor()
  await page.keyboard.press('Enter')
  await section('First tab').waitFor()
  await section('Second tab').click()
  await click('Show all and edit tab titles')
  const title = page.locator('.tab-section-name').nth(1)
  await title.click()
  await page.keyboard.press('Meta+ArrowRight')
  await page.keyboard.type(' notes')
  await section('Second tab notes').waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'Page tabs, keyboard navigation, reordering, new tab contents, deep links, slash menu and renaming passed',
  )
} catch (e) {
  await page.screenshot({ path: 'build/tabs-error.png' })
  console.log('Renderer errors', errors)
  throw e
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}
